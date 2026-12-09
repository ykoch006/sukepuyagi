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
const MAX_SEAT = 255;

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
  const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^([/\\])+/, "");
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
/** @type {Map<number, {ws: import("ws").WebSocket, ip: string, look: object | null, seat: number | null, tokens: number, at: number, alive: boolean}>} */
const people = new Map();
let nextId = 1;

const send = (ws, msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
const others = (id, msg) => {
  const text = JSON.stringify(msg);
  for (const [pid, p] of people) if (pid !== id && p.look && p.ws.readyState === p.ws.OPEN) p.ws.send(text);
};
const everyone = (msg) => others(-1, msg);

// only known fields of the right shape get through; anything else is dropped
const COLOR = /^#[0-9a-f]{6}$/i;
const WORD = /^[a-z][a-z-]{0,23}$/;
const COLORS = ["skin", "hair", "coat", "bag", "accent"];
const WORDS = ["hairStyle", "face", "outfit", "glasses", "hat"];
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
  const me = { ws, ip, look: null, seat: null, tokens: BURST, at: Date.now(), alive: true };
  people.set(id, me);

  ws.on("pong", () => (me.alive = true));
  ws.on("message", (data, binary) => {
    // rate limit: a token bucket per connection; floods get cut off
    const now = Date.now();
    me.tokens = Math.min(BURST, me.tokens + ((now - me.at) / 1000) * REFILL);
    me.at = now;
    if (--me.tokens < 0) return ws.close(1008, "slow down");
    if (binary) return;
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.t === "hello" && !me.look) {
      const look = cleanLook(msg.look);
      if (!look) return ws.close(1008, "bad look");
      me.look = look;
      const peers = [];
      for (const [pid, p] of people) if (pid !== id && p.look) peers.push({ id: pid, look: p.look, seat: p.seat });
      send(ws, { t: "welcome", id, peers });
      others(id, { t: "join", id, look, seat: null });
      return;
    }
    if (!me.look) return;

    if (msg.t === "look") {
      const look = cleanLook(msg.look);
      if (!look) return;
      me.look = look;
      others(id, { t: "look", id, look });
    } else if (msg.t === "seat") {
      const seat = msg.seat === null ? null : Number.isInteger(msg.seat) && msg.seat >= 0 && msg.seat <= MAX_SEAT ? msg.seat : undefined;
      if (seat === undefined || seat === me.seat) return;
      const holder = seat === null ? null : seatHolder(seat);
      if (holder !== null && holder !== id) return send(ws, { t: "deny", seat });
      me.seat = seat;
      // the mover hears it too: that's their go-ahead to walk
      everyone({ t: "seat", id, seat });
    }
  });
  ws.on("close", () => {
    const was = people.get(id);
    people.delete(id);
    if (was?.look) everyone({ t: "leave", id });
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
