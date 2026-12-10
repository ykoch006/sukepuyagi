// the tavli board: drawn on a canvas. drag a checker to where it goes, or click
// it and then the point; hovering shows where it can go, and one checker can
// use several dice in one go. moves slide, hits fly to the bar, the dice
// tumble, and the other player's last moves stay marked for a moment. at a
// table you play whoever else is there (the server keeps the game and checks
// every move); on your own you can play the house.

import { BAR, OFF, apply, houseStep, legalSteps, newGame, nextTurn, rollDice, startTurn, turnDone, type Game, type Player, type Step } from "../../shared/tavli";

export type TableBoard = { players: ({ id: number; name: string } | null)[]; game: Game | null; note: string };
type Options = {
  root: HTMLElement;
  myId: () => number | null;
  // ask the server: join the table's game, make a move, or leave it
  send: (msg: { a: "join" } | { a: "leave" } | ({ a: "move" } & Step)) => void;
  online: () => boolean;
};

const W = 760;
const H = 500;
const FRAME = 18;
const TRAY = 46;
const BARW = 40;
const FIELD_X = FRAME;
const FIELD_W = W - FRAME * 2 - TRAY;
const HALF = (FIELD_W - BARW) / 2;
const PW = HALF / 6;
const R = PW * 0.42;
const HOUSE_DELAY = 750;
const SLIDE = 280;
const TUMBLE = 520;

const COLOURS = {
  frame: "#4a2f1c",
  field: "#d8c4a0",
  light: "#b9874f",
  dark: "#6e2f28",
  bar: "#3d2717",
  pieces: ["#efe6d2", "#2b221d"],
  rims: ["#b8ab92", "#0f0b09"],
  pick: "#7fd3a0",
};

type Pt = { x: number; y: number };
// a place a checker can be: a point 0..23, the bar, or borne off
type Slot = number;
type Slide = { who: Player; from: Pt; to: Pt; slot: Slot; t0: number; dur: number };

const copyGame = (g: Game): Game => ({
  ...g,
  points: g.points.slice(),
  bar: [g.bar[0], g.bar[1]],
  off: [g.off[0], g.off[1]],
  dice: g.dice.slice(),
  rolled: g.rolled && [g.rolled[0], g.rolled[1]],
});

// ── little sounds: a wooden clack, and the dice rattling ──
let audio: AudioContext | null = null;
function clack(gain = 0.12, pitch = 1) {
  try {
    audio ??= new AudioContext();
    const a = audio;
    if (a.state !== "running") return;
    const len = Math.floor(a.sampleRate * 0.05);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1800 * pitch;
    f.Q.value = 1.4;
    const g = a.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(a.destination);
    src.start();
  } catch {}
}
const rattle = () => {
  for (let i = 0; i < 5; i++) setTimeout(() => clack(0.06, 1.6 + Math.random() * 0.6), i * 70 + Math.random() * 30);
};

export function createTavli({ root, myId, send, online }: Options) {
  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const canvas = q<HTMLCanvasElement>(".tvBoard");
  const status = q<HTMLElement>(".tvStatus");
  const g2 = canvas.getContext("2d")!;
  let mode: "table" | "house" = "table";
  let table: TableBoard = { players: [], game: null, note: "" };
  let house: Game | null = null;
  let houseTimer = 0;
  let picked: Slot | null = null;
  let hover: Slot | null = null;
  let drag: { from: Slot; at: Pt; start: Pt; moved: boolean } | null = null;
  let slides: Slide[] = [];
  let tumbleUntil = 0;
  // the other player's moves just made, drawn as arrows for a while
  let marks: { from: Pt; to: Pt; until: number }[] = [];
  // the game as last drawn, to animate from
  let shown: Game | null = null;
  let raf = 0;

  const game = () => (mode === "house" ? house : table.game);
  // which side you're playing (null: watching)
  const side = (): Player | null => {
    if (mode === "house") return 0;
    const i = table.players.findIndex((p) => p?.id === myId());
    return i === 0 || i === 1 ? i : null;
  };
  const view = (): Player => side() ?? 0;
  const busy = () => slides.length > 0 || performance.now() < tumbleUntil;
  const myTurn = () => {
    const g = game();
    return !!g && g.winner === null && g.turn === side() && g.dice.length > 0;
  };

  // ── geometry: where each point sits for whoever's looking ──
  const column = (i: number) => {
    const d = view() === 0 ? i : 23 - i;
    const bottom = d < 12;
    const c = bottom ? 11 - d : d - 12;
    const x = FIELD_X + (c < 6 ? c * PW : HALF + BARW + (c - 6) * PW);
    return { x, bottom };
  };
  const stackStep = Math.min(R * 2, (H / 2 - FRAME - R) / 5);
  const checkerAt = (i: number, k: number): Pt => {
    const { x, bottom } = column(i);
    const kk = Math.min(k, 5);
    return { x: x + PW / 2, y: bottom ? H - FRAME - R - kk * stackStep : FRAME + R + kk * stackStep };
  };
  const barAt = (who: Player, k: number): Pt => {
    const kk = Math.min(k, 3);
    return { x: FIELD_X + HALF + BARW / 2, y: who === view() ? H / 2 + R + 6 + kk * R * 1.6 : H / 2 - R - 6 - kk * R * 1.6 };
  };
  const offAt = (who: Player, k: number): Pt => ({ x: W - FRAME - TRAY / 2 + 2, y: who === view() ? H - FRAME - 5 - k * 9 : FRAME + 5 + k * 9 });

  // ── where a checker can go: one die, or the same checker on with the next ones ──
  const routes = (g: Game, from: Slot) => {
    const out = new Map<Slot, Step[]>();
    const walk = (cur: Game, at: Slot, path: Step[]) => {
      for (const s of legalSteps(cur)) {
        if (s.from !== at) continue;
        const next = [...path, s];
        const had = out.get(s.to);
        if (!had || had.length > next.length) out.set(s.to, next);
        if (s.to === OFF) continue;
        const c = copyGame(cur);
        apply(c, s);
        if (c.dice.length) walk(c, s.to, next);
      }
    };
    walk(g, from, []);
    return out;
  };
  const movable = (g: Game) => new Set(legalSteps(g).map((s) => s.from));

  // pips left to bear everything off
  const pipCount = (g: Game, p: Player) => {
    let n = g.bar[p] * 25;
    for (let i = 0; i < 24; i++) {
      const c = p === 0 ? g.points[i] : -g.points[i];
      if (c > 0) n += c * (p === 0 ? i + 1 : 24 - i);
    }
    return n;
  };

  // ── a new state of the game: slide every checker that moved ──
  const diff = (a: Game, b: Game) => {
    const now = performance.now();
    const mover = a.turn;
    const other: Player = mover === 0 ? 1 : 0;
    const sgn = mover === 0 ? 1 : -1;
    const left: { slot: Slot; pt: Pt }[] = [];
    const arrived: { slot: Slot; pt: Pt }[] = [];
    for (let i = 0; i < 24; i++) {
      const before = Math.max(0, a.points[i] * sgn);
      const after = Math.max(0, b.points[i] * sgn);
      for (let k = after; k < before; k++) left.push({ slot: i, pt: checkerAt(i, k) });
      for (let k = before; k < after; k++) arrived.push({ slot: i, pt: checkerAt(i, k) });
    }
    for (let k = b.bar[mover]; k < a.bar[mover]; k++) left.push({ slot: BAR, pt: barAt(mover, k) });
    for (let k = a.off[mover]; k < b.off[mover]; k++) arrived.push({ slot: OFF, pt: offAt(mover, k) });
    // pair them up in the direction of travel: furthest back with furthest back
    const back = (s: Slot) => (s === BAR ? 99 : s === OFF ? -1 : mover === 0 ? s : 23 - s);
    left.sort((x, y) => back(y.slot) - back(x.slot));
    arrived.sort((x, y) => back(y.slot) - back(x.slot));
    const n = Math.min(left.length, arrived.length);
    const moves: { from: Pt; to: Pt }[] = [];
    for (let i = 0; i < n; i++) {
      slides.push({ who: mover, from: left[i].pt, to: arrived[i].pt, slot: arrived[i].slot, t0: now + i * 90, dur: SLIDE });
      moves.push({ from: left[i].pt, to: arrived[i].pt });
    }
    // their lone checkers that got hit fly to the bar
    const hits: number[] = [];
    for (let i = 0; i < 24; i++) if (a.points[i] * sgn === -1 && b.points[i] * sgn > 0) hits.push(i);
    hits.forEach((i, k) => {
      slides.push({ who: other, from: checkerAt(i, 0), to: barAt(other, a.bar[other] + k), slot: BAR, t0: now + 140, dur: SLIDE + 160 });
    });
    if (n) {
      setTimeout(() => clack(hits.length ? 0.18 : 0.12), SLIDE * 0.85);
      // someone else's moves: keep arrows on them for a few seconds
      if (mover !== side()) marks = [...marks.filter((m) => m.until > now), ...moves.map((m) => ({ ...m, until: now + 4500 }))];
    }
    // a fresh roll
    if (b.rolled && b.winner === null && (b.turn !== a.turn || b.dice.length > a.dice.length)) {
      const wait = n ? SLIDE : 0;
      tumbleUntil = now + wait + TUMBLE;
      setTimeout(rattle, wait);
    }
    if (b.winner !== null && a.winner === null) setTimeout(() => [0, 120, 240].forEach((d, i) => setTimeout(() => clack(0.12, 1 + i * 0.3), d)), SLIDE);
  };
  const show = (g: Game | null) => {
    const copy = g && copyGame(g);
    if (shown && copy) diff(shown, copy);
    else if (copy && copy.winner === null) {
      // a game just starting: roll the dice in
      tumbleUntil = performance.now() + TUMBLE;
      rattle();
    }
    shown = copy;
    kick();
  };

  // ── drawing, a frame at a time while anything moves ──
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const frame = () => {
    raf = 0;
    const now = performance.now();
    slides = slides.filter((s) => now < s.t0 + s.dur);
    marks = marks.filter((m) => m.until > now);
    draw(now);
    if (slides.length || now < tumbleUntil || marks.length || drag) kick();
    else paintStatus();
  };

  const draw = (now: number) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== W * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.fillStyle = COLOURS.frame;
    g2.fillRect(0, 0, W, H);
    g2.fillStyle = COLOURS.field;
    g2.fillRect(FIELD_X, FRAME, FIELD_W, H - FRAME * 2);
    g2.fillStyle = COLOURS.bar;
    g2.fillRect(FIELD_X + HALF, FRAME, BARW, H - FRAME * 2);
    g2.fillStyle = "#2e1d11";
    g2.fillRect(W - FRAME - TRAY + 6, FRAME, TRAY - 6, H / 2 - FRAME - 6);
    g2.fillRect(W - FRAME - TRAY + 6, H / 2 + 6, TRAY - 6, H / 2 - FRAME - 6);

    const g = shown;
    const live = !!g && myTurn() && !busy();
    const from = drag ? drag.from : picked ?? hover;
    const dests = g && live && from !== null ? routes(g, from) : new Map<Slot, Step[]>();
    const sources = g && live ? movable(g) : new Set<number>();

    for (let i = 0; i < 24; i++) {
      const { x, bottom } = column(i);
      const tip = bottom ? H - FRAME - (H / 2 - FRAME) * 0.82 : FRAME + (H / 2 - FRAME) * 0.82;
      const base = bottom ? H - FRAME : FRAME;
      g2.beginPath();
      g2.moveTo(x + 1, base);
      g2.lineTo(x + PW - 1, base);
      g2.lineTo(x + PW / 2, tip);
      g2.closePath();
      g2.fillStyle = i % 2 ? COLOURS.dark : COLOURS.light;
      g2.fill();
      const d = dests.get(i);
      if (d) {
        // a straight move is bright; one using more dice is fainter, with a count
        g2.fillStyle = d.length > 1 ? "rgba(127, 211, 160, 0.3)" : "rgba(127, 211, 160, 0.55)";
        g2.fill();
      }
    }
    if (!g) return;

    // checkers still sliding in aren't drawn at their destination yet
    const hide = new Map<string, number>();
    for (const s of slides) hide.set(`${s.who}:${s.slot}`, (hide.get(`${s.who}:${s.slot}`) ?? 0) + 1);
    const hiding = (who: Player, slot: Slot) => hide.get(`${who}:${slot}`) ?? 0;
    const inHand = (slot: Slot) => (drag?.moved && drag.from === slot ? 1 : 0);

    for (let i = 0; i < 24; i++) {
      const n = Math.abs(g.points[i]);
      if (!n) continue;
      const who: Player = g.points[i] > 0 ? 0 : 1;
      const visible = n - hiding(who, i) - inHand(i);
      const count = Math.min(visible, 6);
      for (let k = 0; k < count; k++) {
        const glow = k === count - 1 ? (picked === i ? 2 : sources.has(i) ? 1 : 0) : 0;
        piece(checkerAt(i, k), who, glow, hover === i && sources.has(i) && picked === null && k === count - 1 ? 1.06 : 1);
      }
      if (visible > 6) label(checkerAt(i, 5), String(visible), who);
    }
    for (const who of [0, 1] as Player[]) {
      const mine = who === view();
      const n = g.bar[who] - hiding(who, BAR) - (mine ? inHand(BAR) : 0);
      const count = Math.min(n, 4);
      for (let k = 0; k < count; k++) {
        const glow = k === count - 1 && mine ? (picked === BAR ? 2 : sources.has(BAR) ? 1 : 0) : 0;
        piece(barAt(who, k), who, glow);
      }
      if (n > 4) label(barAt(who, 3), String(n), who);
      const off = g.off[who] - hiding(who, OFF);
      for (let k = 0; k < off; k++) {
        const p = offAt(who, k);
        g2.fillStyle = COLOURS.pieces[who];
        g2.fillRect(W - FRAME - TRAY + 10, p.y - 3, TRAY - 14, 6);
        g2.strokeStyle = COLOURS.rims[who];
        g2.lineWidth = 1;
        g2.strokeRect(W - FRAME - TRAY + 10, p.y - 3, TRAY - 14, 6);
      }
    }
    if (dests.has(OFF)) {
      g2.fillStyle = "rgba(127, 211, 160, 0.4)";
      g2.fillRect(W - FRAME - TRAY + 6, H / 2 + 6, TRAY - 6, H / 2 - FRAME - 6);
    }
    // how many dice a farther target takes, so it's clear what you're using
    for (const [slot, path] of dests) {
      if (slot === OFF || path.length < 2) continue;
      const { x, bottom } = column(slot);
      g2.fillStyle = "rgba(20, 40, 28, 0.85)";
      g2.font = "bold 11px Helvetica, Arial, sans-serif";
      g2.textAlign = "center";
      g2.textBaseline = "middle";
      g2.fillText(path.map((s) => s.die).join("+"), x + PW / 2, bottom ? H / 2 + 14 : H / 2 - 14);
    }

    for (const m of marks) arrow(m.from, m.to, `rgba(255, 214, 120, ${0.8 * Math.min(1, (m.until - now) / 1200)})`);
    // moving checkers, on a slight arc
    for (const s of slides) {
      const t = Math.min(1, Math.max(0, (now - s.t0) / s.dur));
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const lift = Math.sin(e * Math.PI);
      piece({ x: s.from.x + (s.to.x - s.from.x) * e, y: s.from.y + (s.to.y - s.from.y) * e - lift * 24 }, s.who, 0, 1 + lift * 0.12);
    }
    // the checker in your hand
    if (drag?.moved) piece(drag.at, view(), 2, 1.12);
    drawDice(g, now);
  };
  const piece = (at: Pt, who: Player, glow: number, scale = 1) => {
    const r = R * scale;
    g2.beginPath();
    g2.arc(at.x + 1.5 * scale, at.y + 2 * scale, r, 0, Math.PI * 2);
    g2.fillStyle = "rgba(0, 0, 0, 0.22)";
    g2.fill();
    g2.beginPath();
    g2.arc(at.x, at.y, r, 0, Math.PI * 2);
    g2.fillStyle = COLOURS.pieces[who];
    g2.fill();
    g2.lineWidth = glow ? 3 : 1.5;
    g2.strokeStyle = glow === 2 ? COLOURS.pick : glow === 1 ? "rgba(127, 211, 160, 0.85)" : COLOURS.rims[who];
    g2.stroke();
    g2.beginPath();
    g2.arc(at.x, at.y, r * 0.55, 0, Math.PI * 2);
    g2.strokeStyle = COLOURS.rims[who];
    g2.lineWidth = 1;
    g2.stroke();
  };
  const arrow = (a: Pt, b: Pt, color: string) => {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 - Math.min(60, Math.hypot(b.x - a.x, b.y - a.y) * 0.25);
    g2.strokeStyle = color;
    g2.lineWidth = 3;
    g2.setLineDash([6, 5]);
    g2.beginPath();
    g2.moveTo(a.x, a.y);
    g2.quadraticCurveTo(mx, my, b.x, b.y);
    g2.stroke();
    g2.setLineDash([]);
    const ang = Math.atan2(b.y - my, b.x - mx);
    g2.fillStyle = color;
    g2.beginPath();
    g2.moveTo(b.x, b.y);
    g2.lineTo(b.x - Math.cos(ang - 0.4) * 11, b.y - Math.sin(ang - 0.4) * 11);
    g2.lineTo(b.x - Math.cos(ang + 0.4) * 11, b.y - Math.sin(ang + 0.4) * 11);
    g2.closePath();
    g2.fill();
  };
  const label = (at: Pt, text: string, who: Player) => {
    g2.fillStyle = who === 0 ? "#2b221d" : "#efe6d2";
    g2.font = "bold 13px Helvetica, Arial, sans-serif";
    g2.textAlign = "center";
    g2.textBaseline = "middle";
    g2.fillText(text, at.x, at.y + 1);
  };
  const drawDice = (g: Game, now: number) => {
    if (!g.rolled || g.winner !== null) return;
    const tumbling = now < tumbleUntil;
    const dice = g.rolled[0] === g.rolled[1] ? [g.rolled[0], g.rolled[0], g.rolled[0], g.rolled[0]] : [...g.rolled];
    // dim the ones already used
    const left = g.dice.slice();
    const used = dice.map((d) => {
      const i = left.indexOf(d);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    });
    // on the side of whoever's rolling
    const cx = g.turn === view() ? FIELD_X + HALF + BARW + HALF / 2 : FIELD_X + HALF / 2;
    const size = 30;
    const gap = 8;
    const total = dice.length * size + (dice.length - 1) * gap;
    dice.forEach((d, k) => {
      const face = tumbling ? 1 + Math.floor((now / 70 + k * 3) % 6) : d;
      const x = cx - total / 2 + k * (size + gap) + size / 2;
      const y = H / 2 + (tumbling ? -Math.abs(Math.sin(now / 90 + k * 2)) * 10 : 0);
      g2.save();
      g2.translate(x, y);
      g2.rotate(tumbling ? Math.sin(now / 50 + k) * 0.6 : 0);
      g2.globalAlpha = used[k] && !tumbling ? 0.3 : 1;
      g2.fillStyle = "rgba(0, 0, 0, 0.25)";
      g2.fillRect(-size / 2 + 2, -size / 2 + 3, size, size);
      g2.fillStyle = g.turn === 0 ? "#f4efe4" : "#26201c";
      g2.fillRect(-size / 2, -size / 2, size, size);
      g2.fillStyle = g.turn === 0 ? "#26201c" : "#f4efe4";
      for (const [px, py] of PIPS[face]) {
        g2.beginPath();
        g2.arc(-size / 2 + px * size, -size / 2 + py * size, 2.8, 0, Math.PI * 2);
        g2.fill();
      }
      g2.restore();
    });
  };

  // ── pointing. the canvas is letterboxed inside its box (object-fit:
  // contain), so map through the part the board actually fills ──
  const toBoard = (e: PointerEvent): Pt => {
    const r = canvas.getBoundingClientRect();
    const s = Math.min(r.width / W, r.height / H);
    const ox = r.left + (r.width - W * s) / 2;
    const oy = r.top + (r.height - H * s) / 2;
    return { x: (e.clientX - ox) / s, y: (e.clientY - oy) / s };
  };
  const slotAt = ({ x, y }: Pt): Slot | null => {
    if (x < 0 || y < 0 || x > W || y > H) return null;
    if (x > W - FRAME - TRAY) return OFF;
    if (x > FIELD_X + HALF && x < FIELD_X + HALF + BARW) return BAR;
    for (let i = 0; i < 24; i++) {
      const c = column(i);
      if (x >= c.x && x < c.x + PW && (c.bottom ? y > H / 2 : y < H / 2)) return i;
    }
    return null;
  };
  // make a move: one or more steps of the same checker
  const go = (path: Step[]) => {
    picked = null;
    hover = null;
    if (mode === "table") {
      for (const s of path) send({ a: "move", ...s });
      return;
    }
    const g = house!;
    for (const s of path) apply(g, s);
    show(g);
    afterHouseStep();
  };
  canvas.addEventListener("pointerdown", (e) => {
    const g = shown;
    if (!g || !myTurn() || busy()) return;
    const p = toBoard(e);
    const at = slotAt(p);
    if (at === null) {
      picked = null;
      kick();
      return;
    }
    // somewhere the picked-up checker can go
    if (picked !== null && at !== picked) {
      const path = routes(g, picked).get(at);
      if (path) {
        go(path);
        kick();
        return;
      }
    }
    if (movable(g).has(at)) {
      canvas.setPointerCapture(e.pointerId);
      // a second click on the same checker puts it back down
      drag = { from: at, at: p, start: p, moved: false };
      if (picked === at) drag.from = -99;
      picked = picked === at ? null : at;
    } else picked = null;
    kick();
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = toBoard(e);
    if (drag) {
      if (drag.from !== -99 && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 6) drag.moved = true;
      drag.at = p;
      kick();
      return;
    }
    const g = shown;
    const at = g && myTurn() && !busy() ? slotAt(p) : null;
    const h = at !== null && g && movable(g).has(at) ? at : null;
    const target = picked !== null && at !== null && !!g && routes(g, picked).has(at);
    canvas.style.cursor = h !== null || target ? "pointer" : "";
    if (h !== hover) {
      hover = h;
      kick();
    }
  });
  const drop = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.moved && shown) {
      const at = slotAt(toBoard(e));
      const path = at !== null && at !== d.from ? routes(shown, d.from).get(at) : undefined;
      if (path) go(path);
      // dropped somewhere it can't go: it stays picked up, so a click can finish it
    }
    kick();
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", () => {
    drag = null;
    kick();
  });
  canvas.addEventListener("pointerleave", () => {
    if (!drag && hover !== null) {
      hover = null;
      kick();
    }
  });

  // ── playing the house ──
  const afterHouseStep = () => {
    const g = house;
    if (!g) return;
    paint();
    if (g.winner !== null) return;
    if (turnDone(g)) {
      clearTimeout(houseTimer);
      houseTimer = window.setTimeout(() => {
        if (house !== g) return;
        nextTurn(g, rollDice());
        show(g);
        paint();
        if (g.turn === 1) houseMoves();
        else if (turnDone(g)) afterHouseStep();
      }, HOUSE_DELAY + (g.dice.length && g.turn === 0 ? 900 : 0));
    } else if (g.turn === 1) houseMoves();
  };
  const houseMoves = () => {
    clearTimeout(houseTimer);
    houseTimer = window.setTimeout(() => {
      const g = house;
      if (!g || g.turn !== 1) return;
      const s = houseStep(g);
      if (s) apply(g, s);
      show(g);
      afterHouseStep();
    }, HOUSE_DELAY);
  };
  const playHouse = () => {
    clearTimeout(houseTimer);
    mode = "house";
    house = newGame(Math.random() < 0.5 ? 0 : 1);
    startTurn(house, rollDice());
    shown = null;
    marks = [];
    slides = [];
    show(house);
    picked = null;
    afterHouseStep();
  };

  // ── words and buttons ──
  const buttons = {
    join: q<HTMLButtonElement>('[data-tv="join"]'),
    house: q<HTMLButtonElement>('[data-tv="house"]'),
    leave: q<HTMLButtonElement>('[data-tv="leave"]'),
  };
  buttons.join.addEventListener("click", () => {
    stopHouse();
    send({ a: "join" });
  });
  buttons.house.addEventListener("click", playHouse);
  buttons.leave.addEventListener("click", () => {
    if (mode === "house") stopHouse();
    else send({ a: "leave" });
    paint();
  });
  const stopHouse = () => {
    clearTimeout(houseTimer);
    house = null;
    mode = "table";
    picked = null;
    marks = [];
    slides = [];
    shown = table.game && copyGame(table.game);
  };
  const nameOf = (p: Player) => (mode === "house" ? (p === 0 ? "you" : "the house") : (table.players[p]?.name ?? "someone"));

  const paintStatus = () => {
    const g = game();
    const me = side();
    const waiting = !table.game && table.players.filter(Boolean);
    let text: string;
    if (g) {
      const roll = g.dice.length ? ` · ${g.dice.join(" ")}` : "";
      const pips = me === null ? "" : ` · pips: you ${pipCount(g, me)}, them ${pipCount(g, me === 0 ? 1 : 0)}`;
      if (g.winner !== null) text = g.winner === me ? "you won!" : `${nameOf(g.winner)} won`;
      else if (performance.now() < tumbleUntil && g.turn === me) text = "rolling…";
      else if (myTurn()) text = `your move${roll} · drag a checker, or click it then a point${pips}`;
      else if (me === null) text = `${nameOf(0)} (light) vs ${nameOf(1)} (dark)`;
      else text = `${nameOf(g.turn)} is moving${roll} · you're ${me === 0 ? "light" : "dark"}${pips}`;
    } else if (waiting && waiting.length) {
      text = waiting[0]!.id === myId() ? "waiting for someone at your table to join" : `${waiting[0]!.name} wants to play`;
    } else text = online() ? "nobody's playing at this table" : "play the house while you're on your own";
    if (mode === "table" && table.game && table.note) text += ` · ${table.note}`;
    status.textContent = text;
  };

  function paint() {
    const me = side();
    const tableLive = !!table.game && table.game.winner === null;
    const waiting = !table.game && table.players.filter(Boolean);
    paintStatus();
    const imWaiting = !!waiting && waiting.some((p) => p!.id === myId());
    buttons.join.hidden = mode === "house" || !online() || tableLive || imWaiting;
    buttons.join.textContent = waiting && waiting.length && !imWaiting ? `play ${waiting[0]!.name}` : "play someone here";
    buttons.house.hidden = (mode === "house" && house?.winner === null) || (tableLive && me !== null);
    buttons.house.textContent = mode === "house" ? "play the house again" : "play the house";
    buttons.leave.hidden = !((mode === "house" && house?.winner === null) || (mode === "table" && me !== null && (tableLive || imWaiting)));
    kick();
  }

  return {
    // the server's view of this table's board
    setTable(b: TableBoard) {
      // a new game, rather than a move in the one we're showing
      const fresh = !!b.game && (!table.game || table.game.winner !== null);
      table = b;
      // a real game at your table takes over from the house
      if (b.game && b.game.winner === null && side() !== null && mode === "house") stopHouse();
      if (mode === "table") {
        if (fresh || !b.game) {
          shown = null;
          marks = [];
          slides = [];
        }
        show(b.game);
      }
      // keep a checker you've picked up if it can still move
      if (picked !== null && !(b.game && myTurn() && movable(b.game).has(picked))) picked = null;
      paint();
    },
    clearTable() {
      table = { players: [], game: null, note: "" };
      if (mode === "table") shown = null;
      paint();
    },
    // you got up: any game here stops
    reset() {
      stopHouse();
      table = { players: [], game: null, note: "" };
      shown = null;
      paint();
    },
    paint,
  };
}

// where the pips go on each face, as fractions of the die
const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
  6: [[0.27, 0.25], [0.73, 0.25], [0.27, 0.5], [0.73, 0.5], [0.27, 0.75], [0.73, 0.75]],
};
