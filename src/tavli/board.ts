// the tavli board: drawn on a canvas, played by clicking a checker and then
// where it goes. at a table you play whoever else is there (the server keeps
// the game and checks every move); on your own you can play the house.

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
const HOUSE_DELAY = 650;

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

export function createTavli({ root, myId, send, online }: Options) {
  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const canvas = q<HTMLCanvasElement>(".tvBoard");
  const status = q<HTMLElement>(".tvStatus");
  const g2 = canvas.getContext("2d")!;
  let mode: "table" | "house" = "table";
  let table: TableBoard = { players: [], game: null, note: "" };
  let house: Game | null = null;
  let houseTimer = 0;
  let picked: number | null = null; // a point index, or BAR

  const game = () => (mode === "house" ? house : table.game);
  // which side you're playing (null: watching)
  const side = (): Player | null => {
    if (mode === "house") return 0;
    const i = table.players.findIndex((p) => p?.id === myId());
    return i === 0 || i === 1 ? i : null;
  };
  const view = (): Player => side() ?? 0;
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
  const checkerAt = (i: number, k: number) => {
    const { x, bottom } = column(i);
    const step = Math.min(R * 2, (H / 2 - FRAME - R) / 5);
    const y = bottom ? H - FRAME - R - k * step : FRAME + R + k * step;
    return { x: x + PW / 2, y };
  };

  // ── drawing ──
  const draw = () => {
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
    // the trays for borne-off checkers
    g2.fillStyle = "#2e1d11";
    g2.fillRect(W - FRAME - TRAY + 6, FRAME, TRAY - 6, H / 2 - FRAME - 6);
    g2.fillRect(W - FRAME - TRAY + 6, H / 2 + 6, TRAY - 6, H / 2 - FRAME - 6);

    const g = game();
    const targets = new Set<number>();
    if (g && picked !== null && myTurn()) for (const s of legalSteps(g)) if (s.from === picked) targets.add(s.to);
    const sources = new Set<number>();
    if (g && myTurn() && picked === null) for (const s of legalSteps(g)) sources.add(s.from);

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
      if (targets.has(i)) {
        g2.fillStyle = "rgba(127, 211, 160, 0.45)";
        g2.fill();
      }
    }

    if (g) {
      for (let i = 0; i < 24; i++) {
        const n = Math.abs(g.points[i]);
        if (!n) continue;
        const who: Player = g.points[i] > 0 ? 0 : 1;
        const shown = Math.min(n, 6);
        for (let k = 0; k < shown; k++) {
          const { x, y } = checkerAt(i, k);
          piece(x, y, who, k === shown - 1 && (picked === i || sources.has(i)) ? (picked === i ? 2 : 1) : 0);
        }
        if (n > 6) label(checkerAt(i, 5), String(n), who);
      }
      // the bar: yours below the middle, theirs above
      for (const who of [0, 1] as Player[]) {
        const n = g.bar[who];
        const mineSide = who === view();
        for (let k = 0; k < Math.min(n, 4); k++) {
          const x = FIELD_X + HALF + BARW / 2;
          const y = mineSide ? H / 2 + R + 6 + k * R * 1.6 : H / 2 - R - 6 - k * R * 1.6;
          piece(x, y, who, k === 0 && mineSide && (picked === BAR || sources.has(BAR)) ? (picked === BAR ? 2 : 1) : 0);
        }
        if (n > 4) label({ x: FIELD_X + HALF + BARW / 2, y: mineSide ? H / 2 + R + 6 : H / 2 - R - 6 }, String(n), who);
        // borne off: thin slabs in the tray
        const off = g.off[who];
        for (let k = 0; k < off; k++) {
          g2.fillStyle = COLOURS.pieces[who];
          const y = mineSide ? H - FRAME - 8 - k * 9 : FRAME + 2 + k * 9;
          g2.fillRect(W - FRAME - TRAY + 10, y, TRAY - 14, 6);
        }
      }
      if (targets.has(OFF)) {
        g2.fillStyle = "rgba(127, 211, 160, 0.35)";
        g2.fillRect(W - FRAME - TRAY + 6, H / 2 + 6, TRAY - 6, H / 2 - FRAME - 6);
      }
      drawDice(g);
    }
  };
  const piece = (x: number, y: number, who: Player, glow: 0 | 1 | 2) => {
    g2.beginPath();
    g2.arc(x, y, R, 0, Math.PI * 2);
    g2.fillStyle = COLOURS.pieces[who];
    g2.fill();
    g2.lineWidth = glow ? 3 : 1.5;
    g2.strokeStyle = glow === 2 ? COLOURS.pick : glow === 1 ? "rgba(127, 211, 160, 0.8)" : COLOURS.rims[who];
    g2.stroke();
    g2.beginPath();
    g2.arc(x, y, R * 0.55, 0, Math.PI * 2);
    g2.strokeStyle = COLOURS.rims[who];
    g2.lineWidth = 1;
    g2.stroke();
  };
  const label = (at: { x: number; y: number }, text: string, who: Player) => {
    g2.fillStyle = who === 0 ? "#2b221d" : "#efe6d2";
    g2.font = "bold 13px Helvetica, Arial, sans-serif";
    g2.textAlign = "center";
    g2.textBaseline = "middle";
    g2.fillText(text, at.x, at.y + 1);
  };
  const drawDice = (g: Game) => {
    if (!g.rolled || g.winner !== null) return;
    const dice = g.rolled[0] === g.rolled[1] ? [g.rolled[0], g.rolled[0], g.rolled[0], g.rolled[0]] : [...g.rolled];
    // dim the ones already used
    const left = g.dice.slice();
    const used = dice.map((d) => {
      const i = left.indexOf(d);
      if (i >= 0) {
        left.splice(i, 1);
        return false;
      }
      return true;
    });
    // on the side of whoever's rolling
    const mine = g.turn === view();
    const cx = mine ? FIELD_X + HALF + BARW + HALF / 2 : FIELD_X + HALF / 2;
    const size = 30;
    const gap = 8;
    const total = dice.length * size + (dice.length - 1) * gap;
    dice.forEach((d, k) => {
      const x = cx - total / 2 + k * (size + gap);
      const y = H / 2 - size / 2;
      g2.globalAlpha = used[k] ? 0.35 : 1;
      g2.fillStyle = g.turn === 0 ? "#f4efe4" : "#26201c";
      g2.fillRect(x, y, size, size);
      g2.fillStyle = g.turn === 0 ? "#26201c" : "#f4efe4";
      for (const [px, py] of PIPS[d]) {
        g2.beginPath();
        g2.arc(x + px * size, y + py * size, 2.8, 0, Math.PI * 2);
        g2.fill();
      }
      g2.globalAlpha = 1;
    });
  };

  // ── clicking ──
  const hit = (e: MouseEvent): number | null => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    if (x > W - FRAME - TRAY) return OFF;
    if (x > FIELD_X + HALF && x < FIELD_X + HALF + BARW) return BAR;
    for (let i = 0; i < 24; i++) {
      const c = column(i);
      if (x >= c.x && x < c.x + PW && (c.bottom ? y > H / 2 : y < H / 2)) return i;
    }
    return null;
  };
  canvas.addEventListener("click", (e) => {
    const g = game();
    if (!g || !myTurn()) return;
    const at = hit(e);
    if (at === null) return;
    const steps = legalSteps(g);
    if (picked !== null) {
      // the smallest die that gets there (bearing off can take a bigger one)
      const go = steps.filter((s) => s.from === picked && s.to === at).sort((a, b) => a.die - b.die)[0];
      if (go) {
        picked = null;
        move(go);
        return;
      }
      picked = null;
    }
    if (steps.some((s) => s.from === at)) picked = at;
    paint();
  });

  const move = (s: Step) => {
    if (mode === "table") {
      send({ a: "move", ...s });
      return;
    }
    const g = house!;
    apply(g, s);
    afterHouseStep();
  };

  // ── playing the house ──
  const afterHouseStep = () => {
    const g = house;
    if (!g) return;
    paint();
    if (g.winner !== null) return;
    if (turnDone(g)) {
      clearTimeout(houseTimer);
      houseTimer = window.setTimeout(() => {
        nextTurn(g, rollDice());
        paint();
        if (g.turn === 1) houseMoves();
        else if (turnDone(g)) afterHouseStep();
      }, HOUSE_DELAY);
    } else if (g.turn === 1) houseMoves();
  };
  const houseMoves = () => {
    clearTimeout(houseTimer);
    houseTimer = window.setTimeout(() => {
      const g = house;
      if (!g || g.turn !== 1) return;
      const s = houseStep(g);
      if (s) apply(g, s);
      afterHouseStep();
    }, HOUSE_DELAY);
  };
  const playHouse = () => {
    clearTimeout(houseTimer);
    mode = "house";
    house = newGame(Math.random() < 0.5 ? 0 : 1);
    startTurn(house, rollDice());
    picked = null;
    afterHouseStep();
    paint();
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
  };
  const nameOf = (p: Player) => (mode === "house" ? (p === 0 ? "you" : "the house") : (table.players[p]?.name ?? "someone"));

  function paint() {
    const g = game();
    const me = side();
    const tableLive = !!table.game && table.game.winner === null;
    const waiting = !table.game && table.players.filter(Boolean);
    let text: string;
    if (g) {
      const roll = g.dice.length ? ` · ${g.dice.join(" ")}` : "";
      if (g.winner !== null) text = g.winner === me ? "you won" : `${nameOf(g.winner)} won`;
      else if (myTurn()) text = `your move${roll}`;
      else text = me === null ? `${nameOf(0)} (light) vs ${nameOf(1)} (dark)` : `${nameOf(g.turn)} is moving${roll}`;
    } else if (waiting && waiting.length) {
      text = waiting[0]!.id === myId() ? "waiting for someone at your table to join" : `${waiting[0]!.name} wants to play`;
    } else text = online() ? "nobody's playing at this table" : "play the house while you're on your own";
    if (mode === "table" && table.game && table.note) text += ` · ${table.note}`;
    status.textContent = text;

    const imWaiting = !!waiting && waiting.some((p) => p!.id === myId());
    buttons.join.hidden = mode === "house" || !online() || tableLive || imWaiting;
    buttons.join.textContent = waiting && waiting.length && !imWaiting ? `play ${waiting[0]!.name}` : "play someone here";
    buttons.house.hidden = (mode === "house" && house?.winner === null) || (tableLive && me !== null);
    buttons.house.textContent = mode === "house" ? "play the house again" : "play the house";
    buttons.leave.hidden = !((mode === "house" && house?.winner === null) || (mode === "table" && me !== null && (tableLive || imWaiting)));
    draw();
  }

  return {
    // the server's view of this table's board
    setTable(b: TableBoard) {
      table = b;
      // a real game at your table takes over from the house
      if (b.game && b.game.winner === null && side() !== null) stopHouse();
      picked = null;
      paint();
    },
    clearTable() {
      table = { players: [], game: null, note: "" };
      paint();
    },
    // you got up: any game here stops
    reset() {
      stopHouse();
      table = { players: [], game: null, note: "" };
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
