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
import * as Tavli from "../shared/tavli.ts";
import { createTableGames } from "./tablegames.mjs";
import { cleanMix } from "../shared/mixtape.ts";
import { cleanLayout } from "../shared/furniture.ts";
import { cleanLook, cleanName, cleanText as clean, clientIp, plain, publicLook } from "./clean.mjs";
import { hashToken, openStore } from "./store.mjs";
import { createAuth, originOf } from "./auth.mjs";
import { AURA } from "./economy.mjs";
import * as VAULT from "./vault.mjs";
import { createHash, randomBytes } from "node:crypto";

const PORT = Number(process.env.PORT ?? 8787);
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
// accounts, wallets and what people own. on hosting without a persistent disk
// this is wiped with every restart; see docs/REGULARS.md
// a hosted turso database (DATABASE_URL=libsql://…, with DATABASE_AUTH_TOKEN)
// keeps them on free hosting; otherwise a local file
const DB_PATH = process.env.DATABASE_URL || process.env.DB_PATH || fileURLToPath(new URL("../data/sukepuyagi.db", import.meta.url));
// where the site is served from, comma-separated. sockets from other pages
// are refused, and sign-in only sends people back to these. unset, any
// origin is let in (as before) and a warning says so
const SITES = (process.env.SITE_URL ?? "").split(",").map((s) => originOf(s.trim())).filter(Boolean);
// this server as the outside world reaches it, for discord's redirect
const PUBLIC_URL = process.env.PUBLIC_URL ?? "";
// how many proxies in front of us add to x-forwarded-for (render: 1)
const PROXY_HOPS = process.env.TRUST_PROXY_HOPS ?? "first";
// a minute of sitting, for aura. only ever shortened by the tests
const MINUTE = Number(process.env.AURA_MINUTE_MS) || 60000;
// a connection counts as here while it's answered within this long
const ALIVE = 65000;
const ROOM_CAP = 40;
const PER_IP = 4;
const MAX_MESSAGE = 2048;
// the laptop's private things (vault.mjs): puts and pulls, and their bytes
const VAULT_BURST = 20;
const VAULT_REFILL = 1;
const VAULT_BYTES_BURST = 400_000;
const VAULT_BYTES_REFILL = 20_000;
// a burst allowance, refilled at this rate per second
const BURST = 24;
const REFILL = 4;
// past the allowance messages are dropped; only a long flood is cut off
const FLOOD = 60;
// walking about sends positions often, so those have their own, roomier allowance
const POS_BURST = 20;
const POS_REFILL = 12;
// the town round the café
const POS_LIMIT = 80;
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

const store = await openStore(DB_PATH, process.env.DATABASE_AUTH_TOKEN);
const sameHost = (origin, req) => originOf(origin)?.replace(/^https?:\/\//, "") === req.headers.host;
const devOrigin = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
// a server running on this machine lets local dev pages in as well
const local = !PUBLIC_URL || devOrigin(originOf(PUBLIC_URL) ?? "");
// may a page from this origin open a socket here?
const allowedSite = (origin, req) => {
  if (!SITES.length) return true;
  return SITES.includes(origin) || sameHost(origin, req) || (local && devOrigin(origin));
};
// may sign-in send someone back to this origin? stricter: the one-time code
// travels with them, so never anywhere that isn't ours, setting or not
const signinSite = (origin) => SITES.includes(origin) || origin === originOf(PUBLIC_URL) || (local && devOrigin(origin));
if (!SITES.length) console.warn("SITE_URL isn't set: pages from any origin can open a socket here");
const auth = createAuth({
  clientId: process.env.DISCORD_CLIENT_ID,
  clientSecret: process.env.DISCORD_CLIENT_SECRET,
  publicUrl: PUBLIC_URL,
  sites: signinSite,
  store,
});

const http = createServer(async (req, res) => {
  if (auth.handle(req, res)) return;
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

// a put of laptop things may be bigger; everything else is held to MAX_MESSAGE in handle
const wss = new WebSocketServer({ noServer: true, maxPayload: VAULT.PUT_MESSAGE });
http.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/ws")) return socket.destroy();
  // browsers always say where a page came from; refuse pages from elsewhere
  const origin = req.headers.origin;
  if (origin && !allowedSite(origin, req)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

// ── room state ──
/** @type {Map<number, {ws: import("ws").WebSocket, ip: string, look: object | null, name: string, seat: number | null, tokens: number, at: number, said: number, saidAt: number, alive: boolean}>} */
const people = new Map();
let nextId = 1;
/** @type {{id: number, name: string, text: string, at: number}[]} */
const history = [];

// ── the pegboard: sticky notes anyone can put up (the oldest come down) ──
const NOTE_MAX = 30;
const NOTE_COLORS = ["#f4e27a", "#f4a8b8", "#a8d8f0", "#b8e0a0", "#f4c890"];
/** @type {{id: number, by: string, byId: number, text: string, color: number, ink: Stroke[] | null, at: number}[]} */
const notes = [];
let nextNote = 1;
const notesState = () => ({ t: "notes", notes: notes.map(({ byId, ...n }) => ({ ...n, mine: byId })) });

// ── notebooks: one page per table, drawn on in strokes ──
/** @typedef {{c: number, w: number, p: number[]}} Stroke */
const PAGE_W = 256;
const PAGE_H = 192;
const PAGE_STROKES = 600;
const INK_BURST = 40;
const INK_REFILL = 10;
/** @type {Map<string, Stroke[]>} */
const pages = new Map();
const cleanStroke = (st) => {
  if (!st || typeof st !== "object" || !Array.isArray(st.p) || st.p.length < 2 || st.p.length > 320 || st.p.length % 2) return null;
  const c = Number.isInteger(st.c) && st.c >= 0 && st.c <= 5 ? st.c : null;
  const w = [1, 2, 4, 10].includes(st.w) ? st.w : null;
  if (c === null || w === null) return null;
  const p = [];
  for (let i = 0; i < st.p.length; i += 2) {
    const x = st.p[i];
    const y = st.p[i + 1];
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    p.push(Math.max(0, Math.min(PAGE_W, x)), Math.max(0, Math.min(PAGE_H, y)));
  }
  return { c, w, p };
};

// ── the mural wall in the tatami room: one big shared painting, kept as the
// strokes that made it. when it gets very full the oldest strokes go ──
/** @typedef {{by: number, g: number, k: number, b: number, c: string, w: number, a: number, s: number, p: number[]}} MuralStroke */
const MURAL_W = 1060;
const MURAL_H = 590;
const MURAL_STROKES = 20000;
const MURAL_NUMBERS = 600000;
const PAINT_BURST = 60;
const PAINT_REFILL = 14;
/** @type {MuralStroke[]} */
const mural = [];
let muralNumbers = 0;
// pictures laid on the wall: data urls, sent in pieces (see "paintimg")
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const PICTURE_MAX = 480_000;
const PICTURE_PIECES = 16;
const PICTURE_EVERY = 15_000;
// one piece's message: up to 40k of picture plus the stroke's few fields
const PICTURE_MESSAGE = 41_000;
// how much of the wall's budget a stroke uses: its numbers, or a picture's size
const weight = (st) => st.p.length + (st.img ? Math.ceil(st.img.length / 8) : 0);
// the wall is kept in the database: each stroke gets a row number, and
// changes are written in small batches a few seconds apart
const muralRow = new WeakMap();
let nextRow = 1;
let rowsToAdd = new Map();
let rowsToDrop = [];
for (const { n, stroke } of await store.muralStrokes().catch((err) => (console.error("mural:", err.message), []))) {
  mural.push(stroke);
  muralRow.set(stroke, n);
  muralNumbers += weight(stroke);
  nextRow = Math.max(nextRow, n + 1);
}
const keepStroke = (st) => {
  muralRow.set(st, nextRow);
  rowsToAdd.set(nextRow++, st);
};
const dropStroke = (st) => {
  const n = muralRow.get(st);
  if (n === undefined) return;
  if (!rowsToAdd.delete(n)) rowsToDrop.push(n);
};
const saveMural = async () => {
  if (!rowsToAdd.size && !rowsToDrop.length) return;
  const add = [...rowsToAdd];
  const drop = rowsToDrop;
  rowsToAdd = new Map();
  rowsToDrop = [];
  await store.muralSave(add, drop).catch((err) => {
    console.error("mural save:", err.message);
    // try again next time, keeping anything that changed meanwhile
    for (const [n, st] of add) if (!rowsToAdd.has(n)) rowsToAdd.set(n, st);
    rowsToDrop.push(...drop);
  });
};
setInterval(saveMural, 3000).unref?.();
// on the wall, for everyone, and kept; trimmed from the oldest when it's very full
const addStroke = (st) => {
  mural.push(st);
  muralNumbers += weight(st);
  keepStroke(st);
  everyone({ t: "paint", stroke: st });
  if (mural.length > MURAL_STROKES || muralNumbers > MURAL_NUMBERS) {
    const n = Math.ceil(mural.length * 0.05);
    for (const old of mural.splice(0, n)) {
      muralNumbers -= weight(old);
      dropStroke(old);
    }
    everyone({ t: "muraltrim", n });
  }
};
// a picture's stroke: where it goes on the wall (x, y, w, h) and the picture itself
const cleanPicture = (st, img, by) => {
  if (!st || typeof st !== "object" || typeof img !== "string" || img.length > PICTURE_MAX || !PICTURE.test(img)) return null;
  if (!Array.isArray(st.p) || st.p.length !== 4 || !st.p.every((v) => int(v, -4000, 4000))) return null;
  if (!int(st.g, 0, 1e9) || !int(st.k, 0, 1e9)) return null;
  return { by, g: st.g, k: st.k, b: 0, c: "#000000", w: 1, a: 100, s: 0, p: st.p.slice(), img };
};
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const cleanPaint = (st, by) => {
  if (!st || typeof st !== "object" || !Array.isArray(st.p) || st.p.length < 2 || st.p.length > 400 || st.p.length % 2) return null;
  if (!int(st.b, 0, 6) || !int(st.w, 1, 160) || !int(st.a, 5, 100) || !int(st.s, 0, 2 ** 31) || !int(st.g, 0, 1e9) || !int(st.k, 0, 1e9)) return null;
  if (typeof st.c !== "string" || !/^#[0-9a-f]{6}$/i.test(st.c)) return null;
  const p = [];
  for (let i = 0; i < st.p.length; i += 2) {
    if (!Number.isInteger(st.p[i]) || !Number.isInteger(st.p[i + 1])) return null;
    p.push(Math.max(-40, Math.min(MURAL_W + 40, st.p[i])), Math.max(-40, Math.min(MURAL_H + 40, st.p[i + 1])));
  }
  return { by, g: st.g, k: st.k, b: st.b, c: st.c.toLowerCase(), w: st.w, a: st.a, s: st.s, p };
};

// ── songs played lately, for the shelf ──
const PLAYED_MAX = 16;
/** @type {{kind: string, id: string, title: string, channel: string, by: string, at: number}[]} */
const played = [];

// ── tavli: one board per table ──
/** @type {Map<string, {players: (number | null)[], game: import("../shared/tavli.ts").Game | null, note: string}>} */
const boards = new Map();
const nameOf = (id) => people.get(id)?.name ?? heldName(id) ?? "someone";
function boardState(table) {
  const b = boards.get(table);
  return { t: "tavli", table, players: (b?.players ?? []).map((id) => (id === null ? null : { id, name: nameOf(id) })), game: b?.game ?? null, note: b?.note ?? "" };
}
// everyone sitting at that table, and the two playing
function tellTable(table) {
  const msg = JSON.stringify(boardState(table));
  const b = boards.get(table);
  for (const [pid, p] of people) {
    if (p.ws.readyState !== p.ws.OPEN) continue;
    if ((p.seat !== null && TABLES[p.seat] === table) || b?.players.includes(pid)) p.ws.send(msg);
  }
}
// roll for whoever's turn it is; anyone who can't move passes straight on
function settle(b) {
  const g = b.game;
  let passes = 0;
  while (g && g.winner === null && Tavli.turnDone(g) && passes++ < 6) {
    if (g.dice.length) b.note = `${nameOf(b.players[g.turn])} couldn't move`;
    Tavli.nextTurn(g, Tavli.rollDice());
  }
}
function leaveBoard(id) {
  for (const [table, b] of boards) {
    const side = b.players.indexOf(id);
    if (side < 0) continue;
    // mid-game, the one who stays wins; the board stays up to show it
    if (b.game && b.game.winner === null) {
      b.game.winner = side === 0 ? 1 : 0;
      b.game.dice = [];
      b.note = `${nameOf(id)} left the game`;
    } else if (!b.game) b.note = "";
    // once a game has started each player keeps their side, so an empty slot stays
    if (b.game) b.players[side] = null;
    else b.players.splice(side, 1);
    if (b.players.every((p) => p === null)) boards.delete(table);
    tellTable(table);
  }
}

// ── chess and reversi at a table (tablegames.mjs) ──
const tgames = createTableGames({ nameOf });
function tellGame(table) {
  const msg = JSON.stringify(tgames.state(table));
  const players = tgames.state(table).players.map((p) => p?.id);
  for (const [pid, p] of people) {
    if (p.ws.readyState !== p.ws.OPEN) continue;
    if ((p.seat !== null && TABLES[p.seat] === table) || players.includes(pid)) p.ws.send(msg);
  }
}

// ── friends and statuses ──
// a status is seen by friends only. "invisible" (ghost mode) shows you as
// away from the café to everyone, decided here, not in their browsers
const AVAIL = ["around", "busy", "away", "invisible"];
const connOf = (account) => {
  for (const p of people.values()) if (p.account === account && p.look) return p;
  return null;
};
async function pushFriends(account) {
  const me = connOf(account);
  if (!me) return;
  const list = await store.friends(account);
  const friends = list.map((f) => {
    const c = f.state === "friend" ? connOf(f.id) : null;
    const seen = c && c.status?.avail !== "invisible";
    return {
      publicId: f.publicId,
      name: seen ? c.name : f.name,
      state: f.state,
      online: !!seen,
      avail: seen ? (c.status?.avail ?? "around") : null,
      text: seen ? (c.status?.text ?? "") : "",
      where: seen && c.seat !== null ? TABLES[c.seat] : null,
    };
  });
  const familiar = (await store.familiar(account)).map((f) => ({ publicId: f.publicId, name: f.name, minutes: f.minutes }));
  send(me.ws, { t: "friends", friends, familiar, status: me.status ?? { avail: "around", text: "" } });
}
// a friend's connection, if they're a friend and not invisible
async function visibleFriend(account, publicId) {
  if (typeof publicId !== "string" || publicId.length > 40) return null;
  const them = await store.accountByPublicId(publicId);
  if (!them) return null;
  const row = (await store.friends(account)).find((f) => f.id === them);
  const c = row?.state === "friend" ? connOf(them) : null;
  return c && c.status?.avail !== "invisible" ? c : null;
}
const freeSeatAt = (table) => TABLES.findIndex((t, i) => t === table && seatHolder(i) === null);
// asking a friend for a seat at their table: who asked whom, and when.
// one ask per pair every two minutes
/** @type {Map<string, number>} */
const knocks = new Map();
const KNOCK_GAP = 120_000;
// tell this account's friends (and itself) that something about it changed
async function friendsHear(account) {
  if (!account) return;
  const list = await store.friends(account);
  await Promise.all([account, ...list.filter((f) => f.state === "friend").map((f) => f.id)].map((a) => pushFriends(a)));
}

// ── mail, the noticeboard, reports ──
// text with its line breaks kept: no other control characters, trimmed, capped
const lines = (v, max) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, max) : "");
const CARDS = 6;
async function sendBox(p) {
  if (!p.account) return;
  const [mail, off] = await Promise.all([store.mailbox(p.account), store.mailOff(p.account)]);
  send(p.ws, { t: "mailbox", mail, off });
}
const noticesMsg = async () => ({ t: "notices", notices: await store.notices() });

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
// votes to skip what's playing: half the room (rounded up) skips it
const skipVotes = new Set();
const inRoom = () => [...people.values()].filter((p) => p.look).length;
const skipNeed = () => Math.max(1, Math.ceil(inRoom() / 2));
const musicState = () => ({ t: "music", now: playing, queue, clock: Date.now(), skip: { votes: [...skipVotes], need: skipNeed() } });
// someone voted or left: skip if there are enough votes now
function checkSkip() {
  if (playing && skipVotes.size >= skipNeed()) playNext();
  else everyone(musicState());
}
function playNext() {
  clearTimeout(songTimer);
  skipVotes.clear();
  const song = queue.shift() ?? null;
  playing = song && { ...song, at: Date.now() + SONG_GAP };
  if (song) {
    played.unshift({ kind: song.kind, id: song.id, title: song.title, channel: song.channel, len: song.len, by: song.by, at: Date.now() });
    played.length = Math.min(played.length, PLAYED_MAX);
    everyone({ t: "played", played });
  }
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

// a name for an account's things kept in its own browser: stable, and says
// nothing about the account itself
const vaultKey = (account) => createHash("sha256").update(`vault:${account}`).digest("hex").slice(0, 16);
const send = (ws, msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
const others = (id, msg) => {
  const text = JSON.stringify(msg);
  for (const [pid, p] of people) if (pid !== id && p.look && p.ws.readyState === p.ws.OPEN) p.ws.send(text);
};
const everyone = (msg) => others(-1, msg);

const cleanText = (text) => clean(text, SAY_MAX);

// ── accounts ──
// how someone looks to everyone else: specials only if they own them, the
// title the server worked out, and for guests neither
const show = (p) => publicLook(p.look, p.account ? { owned: p.owned, title: p.wallet?.title } : {});
// what's kept of a look: not the drink in your hand or a title you claimed
const keepable = (look) => {
  const { drink: _d, title: _t, ...rest } = look;
  return rest;
};
const walletMsg = (p) => ({ t: "wallet", balance: p.wallet.balance, owned: p.wallet.owned, title: p.wallet.title, minutes: p.wallet.minutes, days: p.wallet.days });
const refreshWallet = async (p) => {
  p.wallet = await store.wallet(p.account);
  p.owned = new Set(p.wallet?.owned ?? []);
};
// your look may read differently to others now (bought something, a new title)
const reshow = (id, p) => {
  const next = show(p);
  if (JSON.stringify(next) === JSON.stringify(p.shown)) return;
  p.shown = next;
  others(id, { t: "look", id, look: next });
};
const saveLookSoon = (p) => (p.lookDirty = !!p.account);
const flushLook = async (p) => {
  if (!p.lookDirty || !p.account) return;
  p.lookDirty = false;
  await store.saveLook(p.account, keepable(p.look)).catch((err) => console.error("look:", err.message));
};

const seatHolder = (seat) => {
  for (const [id, p] of people) if (p.seat === seat) return id;
  for (const h of held.values()) if (h.seat === seat) return h.id;
  return null;
};

// ── coming back: a connection that drops mid-game keeps its seat and its side
// for a while. it comes back with the resume key it was given (a secret only
// that browser has), or, signed in, as the same account ──
const RESUME_MS = Number(process.env.RESUME_MS) || 60_000;
// anyone else whose connection drops stays in the room this long, so a
// blip doesn't show them walking out and back in
const LINGER_MS = Number(process.env.LINGER_MS) || 8_000;
/** @type {Map<string, {id: number, name: string, seat: number | null, account: string | null, shown: object | null, timer: any}>} */
const held = new Map();
function heldName(id) {
  for (const h of held.values()) if (h.id === id) return h.name;
  return undefined;
}
const tavliLive = (id) => [...boards.values()].some((b) => b.game && b.game.winner === null && b.players.includes(id));
function tellPlaying(id, note) {
  for (const t of tgames.note(id, note)) tellGame(t);
  for (const [table, b] of boards)
    if (b.game && b.game.winner === null && b.players.includes(id)) {
      b.note = note;
      tellTable(table);
    }
}
function dropHeld(key) {
  const h = held.get(key);
  if (!h) return;
  clearTimeout(h.timer);
  // the seat frees now; the name stays for the last note
  h.seat = null;
  everyone({ t: "leave", id: h.id });
  leaveBoard(h.id);
  for (const t of tgames.leave(h.id)) tellGame(t);
  held.delete(key);
  if (h.account) friendsHear(h.account).catch(() => {});
  quiet();
}
// nobody left to listen: the music stops and the queue clears
function quiet() {
  if (people.size || held.size) return;
  clearTimeout(songTimer);
  playing = null;
  queue.length = 0;
}
function resume(key, account, id) {
  let k = typeof key === "string" && held.has(key) ? key : null;
  if (k && held.get(k).account !== account) k = null;
  if (!k && account) for (const [hk, h] of held) if (h.account === account) k = hk;
  if (!k) return null;
  const h = held.get(k);
  clearTimeout(h.timer);
  held.delete(k);
  tgames.rebind(h.id, id);
  for (const b of boards.values()) b.players = b.players.map((p) => (p === h.id ? id : p));
  return h;
}

// ── voice at a table: opt-in, peer to peer. the server only passes the
// connection setup between two people sitting at the same table who both
// turned voice on and haven't blocked each other ──
const RTC_BURST = 40;
const RTC_REFILL = 4;
const RTC_MAX = 8192;
const tableOf = (p) => (p?.seat === null || p?.seat === undefined ? null : TABLES[p.seat]);
async function tellVoices(table) {
  if (!table) return;
  const here = [...people.entries()].filter(([, p]) => p.voice && tableOf(p) === table);
  const lists = [];
  for (const [id, p] of here) {
    const ids = [];
    for (const [oid, o] of here) {
      if (oid === id) continue;
      if (p.account && o.account && (await store.blocked(p.account, o.account))) continue;
      ids.push(oid);
    }
    lists.push([id, p, ids]);
  }
  // everyone's list is set before anyone hears theirs, so a first offer isn't dropped
  const now = lists.filter(([id, p]) => people.get(id) === p && p.voice && tableOf(p) === table);
  for (const [, p, ids] of now) p.voicePeers = new Set(ids.filter((o) => people.get(o)?.voice && tableOf(people.get(o)) === table));
  for (const [, p] of now) send(p.ws, { t: "voices", ids: [...p.voicePeers] });
}
const cleanRtc = (d) => {
  if (!d || typeof d !== "object") return null;
  if (d.sdp && (d.sdp.type === "offer" || d.sdp.type === "answer") && typeof d.sdp.sdp === "string" && d.sdp.sdp.length < RTC_MAX - 200) return { sdp: { type: d.sdp.type, sdp: d.sdp.sdp } };
  const c = d.ice;
  if (c && typeof c.candidate === "string" && c.candidate.length < 600)
    return { ice: { candidate: c.candidate, sdpMid: typeof c.sdpMid === "string" ? c.sdpMid.slice(0, 32) : null, sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null } };
  return null;
};

wss.on("connection", (ws, req) => {
  const ip = clientIp(req, PROXY_HOPS);
  if (people.size >= ROOM_CAP) {
    send(ws, { t: "full" });
    return ws.close(1013, "full");
  }
  if ([...people.values()].filter((p) => p.ip === ip).length >= PER_IP) {
    send(ws, { t: "full" });
    return ws.close(1008, "too many from here");
  }
  const id = nextId++;
  const me = { ws, ip, look: null, name: "guest", seat: null, tokens: BURST, at: Date.now(), said: SAY_BURST, saidAt: Date.now(), finds: FIND_BURST, findAt: Date.now(), moves: POS_BURST, movedAt: Date.now(), pos: null, alive: true, seenAt: Date.now(), account: null, tokenHash: null, owned: null, wallet: null, shown: null, lookDirty: false, voice: false, voicePeers: new Set(), rtcs: RTC_BURST, rtcAt: Date.now(), resume: randomBytes(18).toString("base64url"), earnMs: 0, hereMs: 0, queue: Promise.resolve() };
  people.set(id, me);

  ws.on("pong", () => {
    me.alive = true;
    me.seenAt = Date.now();
  });
  // one message at a time, in the order they came: some wait on the database
  ws.on("message", (data, binary) => {
    me.queue = me.queue.then(() => handle(data, binary)).catch((err) => console.error("message:", err));
  });
  const gone = () => ws.readyState !== ws.OPEN || people.get(id) !== me;
  const handle = async (data, binary) => {
    if (gone()) return;
    const now = Date.now();
    me.seenAt = now;
    if (binary) return;
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      msg = null;
    }
    // only a put of laptop things, or a piece of a mural picture, may be bigger than the usual messages
    const limit = msg?.t === "rtc" || msg?.t === "home" ? RTC_MAX : msg?.t === "paintimg" ? PICTURE_MESSAGE : MAX_MESSAGE;
    if (data.length > limit && msg?.t !== "put") return ws.close(1009, "too big");
    // voice setup comes in a short flurry: its own allowance
    if (msg?.t === "rtc") {
      me.rtcs = Math.min(RTC_BURST, me.rtcs + ((now - me.rtcAt) / 1000) * RTC_REFILL);
      me.rtcAt = now;
      if (--me.rtcs < 0) {
        if (me.rtcs < -FLOOD) return ws.close(1008, "slow down");
        return;
      }
      const to = people.get(msg.to);
      const data = cleanRtc(msg.data);
      if (!data || !to || !me.voice || !to.voice || !me.voicePeers.has(msg.to) || !to.voicePeers.has(id) || tableOf(me) !== tableOf(to) || !tableOf(me)) return;
      return send(to.ws, { t: "rtc", from: id, data });
    }
    // the laptop's private things: their own allowance, by items and by bytes
    if (msg?.t === "put" || msg?.t === "pull") {
      me.vaultOps = Math.min(VAULT_BURST, (me.vaultOps ?? VAULT_BURST) + ((now - (me.vaultAt ?? now)) / 1000) * VAULT_REFILL);
      me.vaultBytes = Math.min(VAULT_BYTES_BURST, (me.vaultBytes ?? VAULT_BYTES_BURST) + ((now - (me.vaultAt ?? now)) / 1000) * VAULT_BYTES_REFILL);
      me.vaultAt = now;
      const q = Number.isSafeInteger(msg.q) ? msg.q : 0;
      if (!me.look) return;
      if (!me.account) return send(ws, { t: "vaultno", q, why: "guest" });
      if (me.vaultOps < 1 || (msg.t === "put" && me.vaultBytes < data.length)) return send(ws, { t: "vaultno", q, why: "slow" });
      me.vaultOps -= 1;
      if (msg.t === "pull") {
        const r = await store.pullItems(me.account, VAULT.cleanSince(msg.since));
        if (gone()) return;
        return send(ws, { t: "items", q, ...r });
      }
      me.vaultBytes -= data.length;
      const put = VAULT.cleanPut(msg.items);
      if (put.why) return send(ws, { t: "vaultno", q, why: put.why });
      const r = await store.putItems(me.account, put.items, now);
      if (gone()) return;
      return send(ws, r.ok ? { t: "putok", q, revs: r.revs, rev: r.rev } : { t: "vaultno", q, why: r.why });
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
    // notebook strokes: their own bucket too, extras dropped rather than cut off
    if (msg?.t === "ink") {
      me.inks = Math.min(INK_BURST, (me.inks ?? INK_BURST) + ((now - (me.inkedAt ?? now)) / 1000) * INK_REFILL);
      me.inkedAt = now;
      if (me.inks < 1 || !me.look) return;
      me.inks -= 1;
      // a stroke on the notebook at your table; everyone sees every notebook
      if (me.seat === null || !TABLES[me.seat]) return;
      const table = TABLES[me.seat];
      const st = cleanStroke(msg.stroke);
      if (!st) return;
      const page = pages.get(table) ?? [];
      page.push(st);
      if (page.length > PAGE_STROKES) page.splice(0, page.length - PAGE_STROKES);
      pages.set(table, page);
      others(id, { t: "ink", table, stroke: st });
      return;
    }
    // mural paint: its own bucket as well. it comes back to the painter too,
    // so everyone ends up with the strokes in the same order
    if (msg?.t === "paint") {
      me.paints = Math.min(PAINT_BURST, (me.paints ?? PAINT_BURST) + ((now - (me.paintedAt ?? now)) / 1000) * PAINT_REFILL);
      me.paintedAt = now;
      if (me.paints < 1 || !me.look) return;
      me.paints -= 1;
      const st = cleanPaint(msg.stroke, id);
      if (!st) return;
      addStroke(st);
      return;
    }
    // a picture laid on the mural, arriving in pieces in order. one picture
    // every few seconds; a piece out of turn drops the whole upload
    if (msg?.t === "paintimg") {
      if (!me.look || !int(msg.i, 0, PICTURE_PIECES - 1) || !int(msg.n, 1, PICTURE_PIECES) || typeof msg.d !== "string" || msg.d.length > 40_000) return;
      if (msg.i === 0) {
        if (now - (me.pictureAt ?? 0) < PICTURE_EVERY) return;
        me.pictureAt = now;
        me.picture = { n: msg.n, parts: [], stroke: msg.stroke };
      }
      const up = me.picture;
      if (!up || up.n !== msg.n || up.parts.length !== msg.i) {
        me.picture = null;
        return;
      }
      up.parts.push(msg.d);
      if (up.parts.length < up.n) return;
      me.picture = null;
      const st = cleanPicture(up.stroke, up.parts.join(""), id);
      if (st) addStroke(st);
      return;
    }
    // everything else: a token bucket per connection; floods get cut off
    me.tokens = Math.min(BURST, me.tokens + ((now - me.at) / 1000) * REFILL);
    me.at = now;
    if (--me.tokens < 0) {
      if (me.tokens < -FLOOD) return ws.close(1008, "slow down");
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.t === "hello" && !me.look) {
      let look = cleanLook(msg.look);
      if (!look) return ws.close(1008, "bad look");
      let name = cleanName(msg.name) ?? "guest";
      // signed in? a one-time code just back from discord, or a saved token
      let account = null;
      let token = null;
      let signin = null;
      if (typeof msg.code === "string") {
        const r = auth.redeem(msg.code);
        if (r && (await store.account(r.account))) {
          account = r.account;
          token = await store.createSession(account, now);
        } else signin = "expired";
      } else if (typeof msg.token === "string") {
        account = await store.resolveSession(msg.token, now);
        if (!account) signin = "forget";
      }
      const acct = account && (await store.account(account));
      if (acct?.banned_until && acct.banned_until > now) {
        send(ws, { t: "banned", until: acct.banned_until });
        return ws.close(4004, "banned");
      }
      if (acct) {
        me.role = acct.role;
        const prof = await store.profile(account);
        // signing in on this browser: an account that already has a look and
        // name keeps them. a new one takes what this browser had. coming back
        // with a token, this browser's look is the newest
        if (token && prof.look) look = cleanLook(prof.look) ?? look;
        else await store.saveLook(account, keepable(look));
        if (token && prof.name) name = prof.name;
        else await store.saveName(account, name);
        me.tokenHash = token ? hashToken(token) : hashToken(msg.token);
        me.account = account;
        await refreshWallet(me);
        if (gone()) return;
        // one connection per account: the older one makes way, so nobody is
        // here twice or earns twice. checked after the last wait, so two
        // arriving together can't both stay
        for (const [pid, p] of people)
          if (pid !== id && p.account === account) {
            p.account = null;
            p.gone = true;
            send(p.ws, { t: "elsewhere" });
            p.ws.close(4001, "elsewhere");
          }
      }
      if (gone()) return;
      me.look = look;
      me.name = name;
      me.shown = show(me);
      // a reload can arrive before the old page's connection has closed: the
      // new one takes over from it, as if it had dropped
      for (const [pid, p] of people)
        if (pid !== id && p.look && typeof msg.resume === "string" && p.resume === msg.resume && p.account === account) {
          people.delete(pid);
          held.set(p.resume, { id: pid, name: p.name, seat: p.seat, account: p.account, shown: p.shown, place: p.place, timer: null });
          skipVotes.delete(pid);
          flushLook(p);
          p.ws.close(4005, "replaced");
        }
      // back from a dropped connection: the same seat, side and place in the room
      const back = resume(msg.resume, account, id);
      // at home (in your apartment): not in the café's room for anyone else
      me.place = msg.place === "home" ? "home" : "cafe";
      if (me.place === "cafe" && back?.seat != null && seatHolder(back.seat) === null) me.seat = back.seat;
      const peers = [];
      for (const [pid, p] of people) if (pid !== id && p.look && p.place !== "home") peers.push({ id: pid, look: p.shown, name: p.name, seat: p.seat, pos: p.seat === null ? p.pos : null, act: p.act ?? null });
      // others who dropped a moment ago are still here for a while
      for (const h of held.values()) if (h.shown && h.place !== "home") peers.push({ id: h.id, look: h.shown, name: h.name, seat: h.seat, pos: null, act: null });
      const since = Date.now() - HISTORY_AGE;
      const you = acct
        ? { look: token ? look : null, name, claimable: !acct.migrated_at, key: vaultKey(account), admin: acct.role === "admin", ...walletMsg(me), t: undefined }
        : null;
      send(ws, { t: "welcome", id, peers, history: history.filter((h) => h.at > since), music: musicState(), auth: { discord: auth.enabled }, you, token, signin, resume: me.resume });
      send(ws, notesState());
      send(ws, { t: "pages", pages: Object.fromEntries(pages) });
      send(ws, { t: "played", played });
      send(ws, { t: "mural", strokes: mural });
      if (me.place === "home") {
        if (back && back.place !== "home") others(id, { t: "leave", id: back.id });
      } else if (back && back.place !== "home") {
        // everyone else just relabels the figure they already have
        others(id, { t: "renew", from: back.id, to: id, look: me.shown, name: me.name });
        if (me.seat !== null) send(ws, { t: "seat", id, seat: me.seat });
        tellPlaying(id, "");
      } else others(id, { t: "join", id, look: me.shown, name: me.name, seat: null });
      if (me.account) friendsHear(me.account).catch(() => {});
      store.notices().then((n) => send(ws, { t: "notices", notices: n }), () => {});
      if (me.account) sendBox(me).catch(() => {});
      return;
    }
    if (!me.look) return;

    if (msg.t === "look") {
      const look = cleanLook(msg.look);
      if (!look) return;
      me.look = look;
      saveLookSoon(me);
      reshow(id, me);
    } else if (msg.t === "name") {
      const name = cleanName(msg.name);
      if (!name || name === me.name) return;
      me.name = name;
      if (me.account) await store.saveName(me.account, name);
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
    } else if (msg.t === "skip") {
      // vote to skip what's playing (again to take the vote back)
      if (!playing || playing.k !== msg.k) return;
      if (skipVotes.has(id)) skipVotes.delete(id);
      else skipVotes.add(id);
      checkSkip();
    } else if (msg.t === "drop") {
      // you can take back your own song, or skip it while it plays
      if (playing?.k === msg.k && playing.byId === id) playNext();
      else {
        const i = queue.findIndex((s) => s.k === msg.k && s.byId === id);
        if (i < 0) return;
        queue.splice(i, 1);
        everyone(musicState());
      }
    } else if (msg.t === "claim") {
      // the one carry-over of this browser's local aura, specials and visits
      if (!me.account) return;
      const local = msg.local && typeof msg.local === "object" ? msg.local : {};
      const r = await store.claim(me.account, { balance: Number(local.balance), owned: local.owned, days: Number(local.days), minutes: Number(local.minutes) }, now);
      await refreshWallet(me);
      if (gone()) return;
      send(ws, { t: "claimed", ok: r.ok, plan: r.ok ? r.plan : null });
      send(ws, walletMsg(me));
      reshow(id, me);
    } else if (msg.t === "buy") {
      if (!me.account) return send(ws, { t: "nope", about: "buy", why: "guest" });
      const r = await store.buy(me.account, msg.item, now);
      await refreshWallet(me);
      if (gone()) return;
      if (!r.ok) send(ws, { t: "nope", about: "buy", item: String(msg.item ?? "").slice(0, 24), why: r.why });
      send(ws, walletMsg(me));
      reshow(id, me);
    } else if (msg.t === "signout") {
      // this device, or every device; either way this connection is a guest's from now on
      if (!me.account) return;
      await flushLook(me);
      if (msg.everywhere === true) await store.endAllSessions(me.account);
      else await store.endSessionHash(me.tokenHash);
      me.gone = true;
      send(ws, { t: "signedout" });
      ws.close(4002, "signed out");
    } else if (msg.t === "forget") {
      // every laptop thing kept for this account
      if (!me.account || msg.sure !== true) return;
      await store.forgetItems(me.account);
      if (!gone()) send(ws, { t: "forgot" });
    } else if (msg.t === "deleteaccount") {
      if (!me.account || msg.sure !== true) return;
      await store.deleteAccount(me.account);
      me.account = null;
      me.lookDirty = false;
      me.gone = true;
      send(ws, { t: "deleted" });
      ws.close(4003, "deleted");
    } else if (msg.t === "tavli") {
      if (me.seat === null) return;
      const table = TABLES[me.seat];
      let b = boards.get(table);
      if (msg.a === "join") {
        // a finished game makes way for a new one
        if (b && b.game?.winner != null) b = undefined;
        if (!b) boards.set(table, (b = { players: [], game: null, note: "" }));
        if (b.players.includes(id) || b.players.length >= 2) return;
        b.players.push(id);
        b.note = b.players.length === 1 ? `${me.name} wants to play` : "";
        if (b.players.length === 2) {
          b.game = Tavli.newGame(Math.random() < 0.5 ? 0 : 1);
          Tavli.startTurn(b.game, Tavli.rollDice());
          settle(b);
        }
        tellTable(table);
      } else if (msg.a === "move") {
        const g = b?.game;
        if (!g || g.winner !== null || b.players[g.turn] !== id) return;
        const step = { from: msg.from, to: msg.to, die: msg.die };
        if (![step.from, step.to, step.die].every(Number.isInteger) || !Tavli.isLegal(g, step)) return;
        Tavli.apply(g, step);
        b.note = g.winner !== null ? `${me.name} won` : "";
        settle(b);
        tellTable(table);
      } else if (msg.a === "leave") leaveBoard(id);
    } else if (msg.t === "status") {
      const avail = AVAIL.includes(msg.avail) ? msg.avail : "around";
      me.status = { avail, text: plain(msg.text, 60) };
      if (me.account) await friendsHear(me.account);
    } else if (msg.t === "friend" && ["join", "knock", "welcome", "decline"].includes(msg.a)) {
      // sitting with a friend: straight to a free seat at their table
      // ("join"), or asking first ("knock", answered "welcome" or "decline")
      if (!me.account) return send(ws, { t: "friendno", why: "signin" });
      if (msg.a === "join" || msg.a === "knock") {
        const c = await visibleFriend(me.account, msg.publicId);
        if (gone()) return;
        if (!c || c.seat === null) return send(ws, { t: "friendno", why: "notseated" });
        const table = TABLES[c.seat];
        if (msg.a === "join") {
          const seat = freeSeatAt(table);
          return send(ws, seat < 0 ? { t: "friendno", why: "tablefull" } : { t: "joinseat", seat, table });
        }
        const key = `${me.account}>${c.account}`;
        if (Date.now() - (knocks.get(key) ?? 0) < KNOCK_GAP) return send(ws, { t: "friendno", why: "knocked" });
        knocks.set(key, Date.now());
        const prof = await store.profile(me.account);
        send(c.ws, { t: "knock", publicId: prof?.publicId, name: me.name, table });
        send(ws, { t: "knocked", name: c.name });
      } else {
        // answering: the one who asked must be a friend still waiting
        const c = await visibleFriend(me.account, msg.publicId);
        if (gone() || !c) return;
        const key = `${c.account}>${me.account}`;
        if (!knocks.has(key)) return;
        knocks.delete(key);
        if (msg.a === "decline" || me.seat === null) return send(c.ws, { t: "friendno", why: "declined" });
        const seat = freeSeatAt(TABLES[me.seat]);
        send(c.ws, seat < 0 ? { t: "friendno", why: "tablefull" } : { t: "joinseat", seat, table: TABLES[me.seat], by: me.name });
      }
    } else if (msg.t === "friend") {
      // ask someone here (by who they are in the room) or someone on your list
      if (!me.account) return send(ws, { t: "friendno", why: "signin" });
      let them = null;
      if (Number.isInteger(msg.peer)) them = people.get(msg.peer)?.account ?? null;
      else if (typeof msg.publicId === "string" && msg.publicId.length <= 40) them = await store.accountByPublicId(msg.publicId);
      if (gone()) return;
      if (!them || them === me.account) return send(ws, { t: "friendno", why: Number.isInteger(msg.peer) ? "guest" : "unknown" });
      if (msg.a === "ask") {
        const r = await store.befriend(me.account, them);
        if (r === "no" || r === "full") send(ws, { t: "friendno", why: r === "full" ? "full" : "unavailable" });
      } else if (msg.a === "remove") await store.unfriend(me.account, them);
      else if (msg.a === "block") await store.block(me.account, them);
      else if (msg.a === "unblock") await store.unblock(me.account, them);
      else return;
      await Promise.all([friendsHear(me.account), friendsHear(them)]);
    } else if (msg.t === "mail") {
      // letters and postcards, between friends only; kept until deleted
      if (!me.account) return send(ws, { t: "mailno", why: "signin" });
      if (msg.a === "box") return sendBox(me);
      if (msg.a === "off") {
        await store.setMailOff(me.account, msg.off === true);
        return sendBox(me);
      }
      if (["read", "archive", "unarchive", "delete"].includes(msg.a) && Number.isInteger(msg.id)) {
        await store.markMail(me.account, msg.id, msg.a);
        return sendBox(me);
      }
      if (msg.a !== "send") return;
      const kind = msg.kind === "card" ? "card" : msg.kind === "tape" ? "tape" : "letter";
      // a mixtape: checked track by track (café tapes that exist, youtube ids)
      const mix = kind === "tape" ? cleanMix(msg.tape, new Set(TAPES.keys())) : null;
      if (kind === "tape" && !mix?.tracks.length) return send(ws, { t: "mailno", why: "empty" });
      const body = lines(msg.body, kind === "letter" ? 2000 : 280) || (mix ? "a mixtape for you" : "");
      if (!body) return send(ws, { t: "mailno", why: "empty" });
      const card = mix ?? (kind === "card" ? { design: Number.isInteger(msg.design) && msg.design >= 0 && msg.design < CARDS ? msg.design : 0, stamp: Number.isInteger(msg.stamp) && msg.stamp >= 0 && msg.stamp < CARDS ? msg.stamp : 0 } : null);
      const them = typeof msg.to === "string" && msg.to.length <= 40 ? await store.accountByPublicId(msg.to) : null;
      const friend = them && (await store.friends(me.account)).some((f) => f.id === them && f.state === "friend");
      if (!friend || (await store.blocked(me.account, them))) return send(ws, { t: "mailno", why: "notfriend" });
      if (await store.mailOff(them)) return send(ws, { t: "mailno", why: "off" });
      const r = await store.sendMail(me.account, them, kind, body, card);
      if (gone()) return;
      if (r.why) return send(ws, { t: "mailno", why: r.why });
      send(ws, { t: "mailsent" });
      await sendBox(me);
      const c = connOf(them);
      if (c) {
        await sendBox(c);
        send(c.ws, { t: "newmail", from: me.name, kind });
      }
    } else if (msg.t === "report") {
      // a pegboard note or a letter you were sent, kept as it is now for an admin to look at
      if (!me.account) return send(ws, { t: "mailno", why: "signin" });
      let ok = false;
      if (msg.kind === "note") {
        const n = notes.find((x) => x.id === msg.id);
        if (n) ok = await store.report(me.account, "note", people.get(n.byId)?.account ?? null, { id: n.id, by: n.by, text: n.text });
      } else if (msg.kind === "mail" && Number.isInteger(msg.id)) {
        const m = await store.mailFor(me.account, msg.id);
        if (m) ok = await store.report(me.account, "mail", m.from_id, { kind: m.kind, body: m.body });
      }
      if (!gone()) send(ws, ok ? { t: "reported" } : { t: "mailno", why: "report" });
    } else if (msg.t === "admin") {
      // the noticeboard and reports: admins only (the account's role, from the store)
      if (me.role !== "admin" || !me.account) return;
      if (msg.a === "notice") {
        const title = plain(msg.title, 80);
        const body = lines(msg.body, 1000);
        if (!title) return;
        const eventAt = Number.isInteger(msg.eventAt) && msg.eventAt > 0 ? msg.eventAt : null;
        await store.addNotice(me.account, title, body, eventAt);
        everyone(await noticesMsg());
      } else if (msg.a === "unnotice" && Number.isInteger(msg.id)) {
        await store.removeNotice(msg.id);
        everyone(await noticesMsg());
      } else if (msg.a === "reports") send(ws, { t: "reports", reports: await store.reports() });
      else if (msg.a === "close" && Number.isInteger(msg.id)) {
        await store.closeReport(msg.id);
        send(ws, { t: "reports", reports: await store.reports() });
      } else if (msg.a === "unnote") {
        const i = notes.findIndex((n) => n.id === msg.id);
        if (i >= 0) notes.splice(i, 1);
        everyone(notesState());
      }
    } else if (msg.t === "home") {
      // your apartment's layout: kept with your account, only real pieces you own
      if (!me.account) return send(ws, { t: "home", guest: true });
      if (msg.a === "get") {
        const layout = await store.home(me.account);
        if (gone()) return;
        return send(ws, { t: "home", layout: layout ? cleanLayout(layout, (i) => !!me.owned?.has(i)) : null });
      }
      if (msg.a === "save") {
        const layout = cleanLayout(msg.layout, (i) => !!me.owned?.has(i));
        await store.saveHome(me.account, layout, now);
        if (gone()) return;
        return send(ws, { t: "home", layout, saved: true });
      }
    } else if (msg.t === "place") {
      // off to your apartment, or back: the café's room stops or starts seeing you
      const at = msg.at === "home" ? "home" : "cafe";
      if (at === me.place) return;
      if (at === "home") {
        if (me.seat !== null) {
          const was = tableOf(me);
          me.seat = null;
          everyone({ t: "seat", id, seat: null });
          leaveBoard(id);
          for (const t of tgames.leave(id)) tellGame(t);
          if (me.voice) {
            me.voice = false;
            tellVoices(was);
          }
        }
        me.place = "home";
        others(id, { t: "leave", id });
      } else {
        me.place = "cafe";
        me.pos = null;
        others(id, { t: "join", id, look: me.shown, name: me.name, seat: null });
      }
      if (me.account) friendsHear(me.account).catch(() => {});
    } else if (msg.t === "sitat") {
      // an invitation link to a table: a free seat there, if there is one
      if (typeof msg.table !== "string" || !TABLES.includes(msg.table) || me.seat !== null) return;
      const seat = freeSeatAt(msg.table);
      send(ws, { t: "joinseat", seat, table: msg.table, by: null });
    } else if (msg.t === "voice") {
      // opt in or out of voice at your table
      me.voice = msg.on === true;
      if (!me.voice) {
        me.voicePeers = new Set();
        send(ws, { t: "voices", ids: [] });
      }
      tellVoices(tableOf(me));
    } else if (msg.t === "tgame") {
      // chess or reversi at the table you're sitting at
      const table = me.seat === null ? null : TABLES[me.seat];
      if (msg.a === "leave") {
        for (const t of tgames.leave(id)) tellGame(t);
        return;
      }
      if (!table) return;
      if (msg.a === "look") return send(ws, tgames.state(table));
      const ok =
        msg.a === "join" ? tgames.join(table, id, msg.kind)
        : msg.a === "move" ? tgames.move(table, id, msg)
        : msg.a === "resign" ? tgames.resign(table, id)
        : false;
      if (ok) tellGame(table);
    } else if (msg.t === "note") {
      // a sticky note: a line of text, and with pin the drawing on your table's notebook
      const text = plain(msg.text, 90);
      const table = me.seat === null ? null : TABLES[me.seat];
      const ink = msg.pin && table ? (pages.get(table) ?? []).slice(-300) : null;
      if (!text && !ink?.length) return;
      if (notes.filter((n) => n.byId === id).length >= 3) return send(ws, { t: "hush", about: "notes" });
      const color = Number.isInteger(msg.color) && msg.color >= 0 && msg.color < NOTE_COLORS.length ? msg.color : 0;
      notes.push({ id: nextNote++, by: me.name, byId: id, text, color, ink: ink?.length ? ink : null, at: Date.now() });
      while (notes.length > NOTE_MAX) notes.shift();
      everyone(notesState());
    } else if (msg.t === "unnote") {
      const i = notes.findIndex((n) => n.id === msg.id && n.byId === id);
      if (i < 0) return;
      notes.splice(i, 1);
      everyone(notesState());
    } else if (msg.t === "act") {
      // what you're up to, for others to see: painting the mural (with this colour), or nothing
      const act = typeof msg.paint === "string" && /^#[0-9a-f]{6}$/i.test(msg.paint) ? msg.paint.toLowerCase() : null;
      if (act === (me.act ?? null)) return;
      me.act = act;
      others(id, { t: "act", id, paint: act });
    } else if (msg.t === "unpaint") {
      // take back your own: one gesture, or everything you've painted
      const all = msg.all === true;
      if (!all && !int(msg.g, 0, 1e9)) return;
      let gone = 0;
      for (let i = mural.length - 1; i >= 0; i--) {
        const st = mural[i];
        if (st.by === id && (all || st.g === msg.g)) {
          muralNumbers -= weight(st);
          dropStroke(st);
          mural.splice(i, 1);
          gone++;
        }
      }
      if (gone) everyone(all ? { t: "unpaint", by: id, all: true } : { t: "unpaint", by: id, g: msg.g });
    } else if (msg.t === "wipe") {
      if (me.seat === null || !TABLES[me.seat]) return;
      const table = TABLES[me.seat];
      pages.delete(table);
      everyone({ t: "page", table, strokes: [] });
    } else if (msg.t === "seat") {
      const seat = msg.seat === null ? null : Number.isInteger(msg.seat) && msg.seat >= 0 && msg.seat <= MAX_SEAT ? msg.seat : undefined;
      if (seat === undefined || seat === me.seat) return;
      if (seat !== null && me.place === "home") return send(ws, { t: "deny", seat });
      const holder = seat === null ? null : seatHolder(seat);
      if (holder !== null && holder !== id) return send(ws, { t: "deny", seat });
      const was = tableOf(me);
      me.seat = seat;
      if (me.voice && was !== tableOf(me)) {
        me.voicePeers = new Set();
        send(ws, { t: "voices", ids: [] });
        tellVoices(was);
        tellVoices(tableOf(me));
      }
      if (seat !== null) me.pos = null;
      // the mover hears it too: that's their go-ahead to walk
      everyone({ t: "seat", id, seat });
      if (me.account) friendsHear(me.account).catch(() => {});
    }
  };
  ws.on("close", () => {
    const was = people.get(id);
    if (was) flushLook(was);
    people.delete(id);
    if (was?.voice) tellVoices(tableOf(was));
    // their skip vote goes with them, and fewer votes may now be enough
    skipVotes.delete(id);
    if (was?.look && playing) checkSkip();
    if (!was?.look) return quiet();
    // they stay a few seconds in case it's a blip; mid-game, their seat and
    // side wait a minute. signed out or deleted: gone at once
    const game = tgames.live(id) || tavliLive(id);
    const key = was.resume;
    held.set(key, { id, name: was.name, seat: was.seat, account: was.account, shown: was.shown, place: was.place, timer: null });
    if (was.gone) return dropHeld(key);
    held.get(key).timer = setTimeout(() => dropHeld(key), game ? RESUME_MS : LINGER_MS);
    if (game) tellPlaying(id, `${was.name} lost the connection: waiting a minute for them`);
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

// ── aura: a minute of sitting is one aura, for signed-in people, counted here ──
// whole minutes go to the database together, a few times a minute at most.
// the part of a minute not yet whole stays in memory (a restart loses less
// than a minute). a connection that's stopped answering stops counting.
const TICK = Math.min(20000, Math.max(50, MINUTE / 3));
let tickAt = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(now - tickAt, TICK * 2);
  tickAt = now;
  const due = [];
  for (const [id, p] of people) {
    // time in your apartment isn't time at the café: no aura, no visit minutes
    if (!p.account || !p.look || now - p.seenAt > ALIVE || p.place === "home") continue;
    p.hereMs += dt;
    if (p.seat !== null) p.earnMs += dt * AURA.rate;
    const aura = Math.floor(p.earnMs / MINUTE);
    const minutes = Math.floor(p.hereMs / MINUTE);
    if (!aura && !minutes) continue;
    p.earnMs -= aura * MINUTE;
    p.hereMs -= minutes * MINUTE;
    due.push({ id, p, entry: { id: p.account, aura, minutes } });
  }
  if (!due.length) return;
  crediting = crediting.then(async () => {
    try {
      await store.credit(due.map((d) => d.entry), now);
    } catch (err) {
      // not written: give the minutes back to try again next time
      console.error("aura:", err.message);
      for (const { p, entry } of due) {
        p.earnMs += entry.aura * MINUTE;
        p.hereMs += entry.minutes * MINUTE;
      }
      return;
    }
    for (const { id, p } of due) {
      if (people.get(id) !== p || !p.account) continue;
      await refreshWallet(p);
      if (!p.wallet) continue;
      send(p.ws, walletMsg(p));
      reshow(id, p);
    }
  });
}, TICK);
// familiar faces: each minute, every two signed-in people at the same table
// (neither invisible) get a minute together
setInterval(() => {
  const now = Date.now();
  const at = new Map();
  for (const p of people.values()) {
    if (!p.account || !p.look || p.seat === null || p.status?.avail === "invisible" || now - p.seenAt > ALIVE) continue;
    const t = TABLES[p.seat];
    if (!at.has(t)) at.set(t, []);
    at.get(t).push(p.account);
  }
  const pairs = [];
  for (const list of at.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) pairs.push([list[i], list[j]]);
  store.together(pairs, now)?.catch((err) => console.error("together:", err.message));
  for (const [k, when] of knocks) if (now - when > KNOCK_GAP * 5) knocks.delete(k);
}, MINUTE).unref();
// one credit at a time, so a slow database never has two overlapping
let crediting = Promise.resolve();

// looks are written a little after they change, not on every click
setInterval(() => {
  for (const p of people.values()) flushLook(p);
}, 15000);

// expired sessions, old ledger lines, stale sign-in states
setInterval(() => {
  store.sweep().catch((err) => console.error("sweep:", err.message));
  auth.sweep();
}, 60 * 60 * 1000).unref();

http.listen(PORT, () => console.log(`café server on http://localhost:${http.address().port} (ws at /ws)`));

// let in-flight looks reach the disk on the way down
const shutdown = async () => {
  await Promise.all([...people.values()].map(flushLook));
  // the last few seconds of painting
  await saveMural();
  store.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
