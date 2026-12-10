// the café's realtime server: one public room for now.
//
// it owns who is here and which seat each person holds. clients only send
// their look and the seat they want; every browser walks people there itself
// with the same nav grid, so positions never need streaming.
//
// it also serves the built site from dist/, so one process can run the lot:
//   npm run build && npm run server
// in development vite proxies /ws here instead.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT ?? 8787);
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const ROOM_CAP = 40;
const PER_IP = 4;
const MAX_MESSAGE = 2048;
// a burst allowance, refilled at this rate per second
const BURST = 12;
const REFILL = 3;
// walking about sends positions often, so those have their own, roomier allowance
const POS_BURST = 20;
const POS_REFILL = 12;
const POS_LIMIT = 60;
// which table each seat belongs to, by seat id; the client checks it matches the room
const TABLES = JSON.parse(readFileSync(new URL("../shared/tables.json", import.meta.url), "utf8"));
const MAX_SEAT = TABLES.length - 1;
// chat has its own, slower bucket: a few lines at once, then one every two seconds
const SAY_BURST = 4;
const SAY_REFILL = 0.5;
const SAY_MAX = 200;
// newcomers see the last few room lines, if they're recent
const HISTORY = 20;
const HISTORY_AGE = 30 * 60 * 1000;
// music: a shared queue of youtube videos. the server searches youtube (so the
// api key stays here), remembers what it found, and keeps the order and when
// each song started; every browser plays it in youtube's own player, in step.
const YOUTUBE_KEY = process.env.YOUTUBE_API_KEY ?? "";
// the café's own tapes: generated in the browser, so only their ids and lengths live here
const TAPES = new Map(JSON.parse(readFileSync(new URL("../shared/tracks.json", import.meta.url), "utf8")).map((t) => [t.id, t]));
const QUEUE_MAX = 12;
const QUEUE_EACH = 2;
// nothing longer than this, so one person can't fill an evening
const SONG_MAX = 12 * 60;
// a moment between songs, and lead time so everyone starts together
const SONG_GAP = 2500;
// searches cost a lot of the daily youtube quota, so they're slow and cached
const FIND_BURST = 3;
const FIND_REFILL = 1 / 10;
const FIND_TTL = 6 * 60 * 60 * 1000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

const http = createServer(async (req, res) => {
  // static files from dist/, falling back to index.html
  let path;
  try {
    path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^([/\\])+/, "");
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = join(DIST, path || "index.html");
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    try {
      res.writeHead(200, { "content-type": TYPES[".html"] }).end(await readFile(join(DIST, "index.html")));
    } catch {
      res.writeHead(404).end("not built: run npm run build");
    }
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
http.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/ws")) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

// ── room state ──
/** @type {Map<number, {ws: import("ws").WebSocket, ip: string, look: object | null, name: string, seat: number | null, tokens: number, at: number, said: number, saidAt: number, alive: boolean}>} */
const people = new Map();
let nextId = 1;
/** @type {{id: number, name: string, text: string, at: number}[]} */
const history = [];

// ── music ──
/** @typedef {{id: string, title: string, channel: string, len: number}} Video */
// kind "tape" is one of the café's own pieces, "yt" a youtube video
/** @typedef {{k: number, kind: "tape" | "yt", id: string, title: string, channel: string, len: number, by: string, byId: number, at?: number}} Song */
/** @type {Song | null} */
let playing = null;
/** @type {Song[]} */
const queue = [];
let nextSong = 1;
let songTimer = null;
const musicState = () => ({ t: "music", now: playing, queue, clock: Date.now() });
function playNext() {
  clearTimeout(songTimer);
  const song = queue.shift() ?? null;
  playing = song && { ...song, at: Date.now() + SONG_GAP };
  if (playing) songTimer = setTimeout(playNext, SONG_GAP + playing.len * 1000);
  everyone(musicState());
}

// videos seen in search results: only these can be queued, and we know their length
/** @type {Map<string, Video>} */
const videos = new Map();
/** @type {Map<string, {at: number, items: Video[]}>} */
const searches = new Map();
const remember = (map, key, value, cap) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > cap) map.delete(map.keys().next().value);
};
// "PT1H2M3S" to seconds
const seconds = (iso) => {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? "");
  return m ? (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0)) : 0;
};
const plain = (text, max) => String(text ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
/** @returns {Promise<Video[]>} */
async function findVideos(q) {
  const cached = searches.get(q);
  if (cached && Date.now() - cached.at < FIND_TTL) return cached.items;
  const api = "https://www.googleapis.com/youtube/v3";
  const found = await fetch(`${api}/search?${new URLSearchParams({ part: "snippet", type: "video", videoEmbeddable: "true", safeSearch: "moderate", maxResults: "8", q, key: YOUTUBE_KEY })}`);
  if (!found.ok) throw new Error(`search ${found.status}: ${(await found.text()).slice(0, 200)}`);
  const ids = ((await found.json()).items ?? []).map((i) => i.id?.videoId).filter(Boolean);
  if (!ids.length) return [];
  // search doesn't say how long anything is, or whether it really plays embedded
  const detail = await fetch(`${api}/videos?${new URLSearchParams({ part: "snippet,contentDetails,status", id: ids.join(","), key: YOUTUBE_KEY })}`);
  if (!detail.ok) throw new Error(`videos ${detail.status}`);
  const items = [];
  for (const v of (await detail.json()).items ?? []) {
    const len = seconds(v.contentDetails?.duration);
    // live streams have no length; very long mixes would hog the room
    if (!v.status?.embeddable || len < 1 || len > SONG_MAX) continue;
    const video = { id: v.id, title: plain(v.snippet?.title, 120), channel: plain(v.snippet?.channelTitle, 60), len };
    remember(videos, v.id, video, 3000);
    items.push(video);
  }
  remember(searches, q, { at: Date.now(), items }, 500);
  return items;
}

const send = (ws, msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
const others = (id, msg) => {
  const text = JSON.stringify(msg);
  for (const [pid, p] of people) if (pid !== id && p.look && p.ws.readyState === p.ws.OPEN) p.ws.send(text);
};
const everyone = (msg) => others(-1, msg);

// only known fields of the right shape get through; anything else is dropped
const COLOR = /^#[0-9a-f]{6}$/i;
const WORD = /^[a-z][a-z-]{0,23}$/;
const COLORS = ["skin", "hair", "coat", "bag", "accent", "laptop"];
const WORDS = ["hairStyle", "face", "outfit", "glasses", "hat", "sticker"];
const FLAGS = ["headphones", "scarf"];
function cleanLook(look) {
  if (!look || typeof look !== "object") return null;
  const out = {};
  for (const k of COLORS) if (typeof look[k] === "string" && COLOR.test(look[k])) out[k] = look[k];
  for (const k of WORDS) if (typeof look[k] === "string" && WORD.test(look[k])) out[k] = look[k];
  for (const k of FLAGS) if (typeof look[k] === "boolean") out[k] = look[k];
  if (Array.isArray(look.specials)) out.specials = look.specials.filter((s) => typeof s === "string" && WORD.test(s)).slice(0, 8);
  // a look needs at least the three base colours
  return out.skin && out.hair && out.coat ? out : null;
}

// names: letters, digits and single spaces, lowercase, up to 20 characters
function cleanName(name) {
  if (typeof name !== "string") return null;
  const n = name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/ +/g, " ").trim().slice(0, 20).trim();
  return n || null;
}
// chat lines: no control or invisible formatting characters, whitespace
// collapsed, capped in length
function cleanText(text) {
  if (typeof text !== "string") return null;
  const t = text.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, SAY_MAX).trim();
  return t || null;
}

const seatHolder = (seat) => {
  for (const [id, p] of people) if (p.seat === seat) return id;
  return null;
};

wss.on("connection", (ws, req) => {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
  if (people.size >= ROOM_CAP) {
    send(ws, { t: "full" });
    return ws.close(1013, "full");
  }
  if ([...people.values()].filter((p) => p.ip === ip).length >= PER_IP) {
    send(ws, { t: "full" });
    return ws.close(1008, "too many from here");
  }
  const id = nextId++;
  const me = { ws, ip, look: null, name: "guest", seat: null, tokens: BURST, at: Date.now(), said: SAY_BURST, saidAt: Date.now(), finds: FIND_BURST, findAt: Date.now(), moves: POS_BURST, movedAt: Date.now(), pos: null, alive: true };
  people.set(id, me);

  ws.on("pong", () => (me.alive = true));
  ws.on("message", (data, binary) => {
    const now = Date.now();
    if (binary) return;
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      msg = null;
    }
    // walking positions: a separate bucket, and extras are just dropped
    if (msg?.t === "pos") {
      me.moves = Math.min(POS_BURST, me.moves + ((now - me.movedAt) / 1000) * POS_REFILL);
      me.movedAt = now;
      if (me.moves < 1 || !me.look) return;
      me.moves -= 1;
      const { x, z, yaw } = msg;
      if (![x, z, yaw].every((v) => typeof v === "number" && Number.isFinite(v)) || Math.abs(x) > POS_LIMIT || Math.abs(z) > POS_LIMIT) return;
      me.pos = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 100) / 100 };
      others(id, { t: "pos", id, ...me.pos });
      return;
    }
    // everything else: a token bucket per connection; floods get cut off
    me.tokens = Math.min(BURST, me.tokens + ((now - me.at) / 1000) * REFILL);
    me.at = now;
    if (--me.tokens < 0) return ws.close(1008, "slow down");
    if (!msg || typeof msg !== "object") return;

    if (msg.t === "hello" && !me.look) {
      const look = cleanLook(msg.look);
      if (!look) return ws.close(1008, "bad look");
      me.look = look;
      me.name = cleanName(msg.name) ?? "guest";
      const peers = [];
      for (const [pid, p] of people) if (pid !== id && p.look) peers.push({ id: pid, look: p.look, name: p.name, seat: p.seat, pos: p.seat === null ? p.pos : null });
      const since = Date.now() - HISTORY_AGE;
      send(ws, { t: "welcome", id, peers, history: history.filter((h) => h.at > since), music: musicState() });
      others(id, { t: "join", id, look, name: me.name, seat: null });
      return;
    }
    if (!me.look) return;

    if (msg.t === "look") {
      const look = cleanLook(msg.look);
      if (!look) return;
      me.look = look;
      others(id, { t: "look", id, look });
    } else if (msg.t === "name") {
      const name = cleanName(msg.name);
      if (!name || name === me.name) return;
      me.name = name;
      everyone({ t: "name", id, name });
    } else if (msg.t === "say") {
      me.said = Math.min(SAY_BURST, me.said + ((now - me.saidAt) / 1000) * SAY_REFILL);
      me.saidAt = now;
      if (me.said < 1) return send(ws, { t: "hush" });
      const text = cleanText(msg.text);
      if (!text) return;
      const table = msg.scope === "table";
      // table talk only reaches the people at your table, so you need a seat for it
      if (table && me.seat === null) return;
      me.said -= 1;
      const line = { t: "said", id, name: me.name, text, scope: table ? "table" : "room", at: now };
      const json = JSON.stringify(line);
      for (const p of people.values()) {
        if (!p.look || p.ws.readyState !== p.ws.OPEN) continue;
        if (table && (p.seat === null || TABLES[p.seat] !== TABLES[me.seat])) continue;
        p.ws.send(json);
      }
      if (!table) {
        history.push({ id, name: me.name, text, at: now });
        if (history.length > HISTORY) history.shift();
      }
    } else if (msg.t === "find") {
      const q = typeof msg.q === "string" ? plain(msg.q, 80).toLowerCase() : "";
      if (!q) return;
      if (!YOUTUBE_KEY) return send(ws, { t: "found", q, items: [], error: "search isn't set up here" });
      me.finds = Math.min(FIND_BURST, me.finds + ((now - me.findAt) / 1000) * FIND_REFILL);
      me.findAt = now;
      if (!searches.has(q)) {
        if (me.finds < 1) return send(ws, { t: "found", q, items: [], error: "searching too fast. try again in a few seconds" });
        me.finds -= 1;
      }
      findVideos(q).then(
        (items) => send(ws, { t: "found", q, items }),
        (err) => {
          console.error("youtube:", err.message);
          send(ws, { t: "found", q, items: [], error: "youtube didn't answer. try again later" });
        },
      );
    } else if (msg.t === "queue") {
      const tape = msg.kind === "tape" && typeof msg.id === "string" ? TAPES.get(msg.id) : undefined;
      const video = msg.kind === "yt" && typeof msg.id === "string" ? videos.get(msg.id) : undefined;
      if ((!tape && !video) || queue.length >= QUEUE_MAX) return;
      if (queue.filter((s) => s.byId === id).length >= QUEUE_EACH) return send(ws, { t: "hush", about: "queue" });
      const song = tape
        ? { kind: "tape", id: tape.id, title: tape.name, channel: "café tapes", len: tape.len }
        : { kind: "yt", id: video.id, title: video.title, channel: video.channel, len: video.len };
      queue.push({ k: nextSong++, ...song, by: me.name, byId: id });
      if (playing) everyone(musicState());
      else playNext();
    } else if (msg.t === "drop") {
      // you can take back your own song, or skip it while it plays
      if (playing?.k === msg.k && playing.byId === id) playNext();
      else {
        const i = queue.findIndex((s) => s.k === msg.k && s.byId === id);
        if (i < 0) return;
        queue.splice(i, 1);
        everyone(musicState());
      }
    } else if (msg.t === "seat") {
      const seat = msg.seat === null ? null : Number.isInteger(msg.seat) && msg.seat >= 0 && msg.seat <= MAX_SEAT ? msg.seat : undefined;
      if (seat === undefined || seat === me.seat) return;
      const holder = seat === null ? null : seatHolder(seat);
      if (holder !== null && holder !== id) return send(ws, { t: "deny", seat });
      me.seat = seat;
      if (seat !== null) me.pos = null;
      // the mover hears it too: that's their go-ahead to walk
      everyone({ t: "seat", id, seat });
    }
  });
  ws.on("close", () => {
    const was = people.get(id);
    people.delete(id);
    if (was?.look) everyone({ t: "leave", id });
    // nobody left to listen: the music stops and the queue clears
    if (people.size === 0) {
      clearTimeout(songTimer);
      playing = null;
      queue.length = 0;
    }
  });
});

// drop connections that stopped answering (closed laptops, lost wifi)
setInterval(() => {
  for (const p of people.values()) {
    if (!p.alive) {
      p.ws.terminate();
      continue;
    }
    p.alive = false;
    p.ws.ping();
  }
}, 30000);

http.listen(PORT, () => console.log(`café server on http://localhost:${PORT} (ws at /ws)`));
