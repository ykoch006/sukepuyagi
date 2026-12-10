// chess and reversi against the computer. click a piece then a square
// (chess), or a square (reversi); arrow keys move round the board and enter
// picks. playing at a table against someone is in a later step: these use
// the same rules (shared/), which the server will check.

import * as chess from "../../../../shared/chess";
import * as rev from "../../../../shared/reversi";
import { button, el, type AppCtx } from "../ui";

const GLYPH: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙", k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const PIECE: Record<string, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

// a grid of 64 squares with keyboard movement
function grid(host: HTMLElement, onPick: (i: number) => void) {
  const squares: HTMLButtonElement[] = [];
  let at = 0;
  for (let i = 0; i < 64; i++) {
    const s = el("button", "sq") as HTMLButtonElement;
    s.type = "button";
    s.dataset.dark = String((Math.floor(i / 8) + (i % 8)) % 2 === 1);
    s.tabIndex = i === 0 ? 0 : -1;
    s.addEventListener("click", () => onPick(i));
    s.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
      if (d === undefined) return;
      const j = i + d;
      if (j < 0 || j > 63 || (d === -1 && i % 8 === 0) || (d === 1 && j % 8 === 0)) return;
      e.preventDefault();
      squares[at].tabIndex = -1;
      at = j;
      squares[j].tabIndex = 0;
      squares[j].focus();
    });
    squares.push(s);
  }
  host.replaceChildren(...squares);
  return squares;
}

export function mountChess(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("boardApp");
  let g = chess.start();
  let you: chess.Color = "w";
  let depth = 2;
  let picked: number | null = null;
  let history: chess.Game[] = [];
  let thinking = false;
  let promoFor: chess.Move | null = null;

  const tools = el("div", "appTools");
  const side = button("appBtn", "you: white", () => {
    you = you === "w" ? "b" : "w";
    side.textContent = `you: ${you === "w" ? "white" : "black"}`;
    fresh();
  });
  const level = el("select", "appField");
  level.setAttribute("aria-label", "how hard");
  for (const [v, n] of [
    ["1", "easy"],
    ["2", "middling"],
    ["3", "harder (slower)"],
  ])
    level.append(Object.assign(el("option", "", n), { value: v }));
  level.value = "2";
  level.addEventListener("change", () => (depth = Number(level.value)));
  const undo = button("appBtn", "take back", () => {
    if (thinking || !history.length) return;
    // back to your last turn
    g = history.pop()!;
    while (history.length && g.turn !== you) g = history.pop()!;
    picked = null;
    paint();
  });
  const resign = button("appBtn", "resign", () => {
    if (g.result) return;
    history.push(g);
    g = chess.resign(g, you);
    paint();
  });
  tools.append(button("appBtn", "new game", fresh), side, level, undo, resign);
  const status = el("p", "boardStatus");
  status.setAttribute("aria-live", "polite");
  const host = el("div", "boardGrid");
  const promo = el("div", "appTools promoPick");
  promo.hidden = true;
  for (const p of ["q", "r", "b", "n"] as const)
    promo.append(
      button("appBtn", PIECE[p], () => {
        if (!promoFor) return;
        go({ ...promoFor, promo: p });
        promoFor = null;
        promo.hidden = true;
      }),
    );
  const wrap = el("div", "boardWrap");
  wrap.append(host);
  body.append(tools, status, wrap, promo);
  const squares = grid(host, pick);

  // the board turns round when you play black
  const view = (i: number) => (you === "w" ? i : 63 - i);

  function fresh() {
    g = chess.start();
    history = [];
    picked = null;
    paint();
    if (g.turn !== you) think();
  }
  function go(m: chess.Move) {
    const n = chess.play(g, m);
    if (!n) return;
    history.push(g);
    g = n;
    picked = null;
    paint();
    if (!g.result && g.turn !== you) think();
  }
  function think() {
    thinking = true;
    paint();
    // let the board show the move first
    window.setTimeout(() => {
      const m = chess.computer(g, depth);
      thinking = false;
      if (m) {
        history.push(g);
        g = chess.play(g, m)!;
      }
      paint();
    }, 60);
  }
  function pick(cell: number) {
    if (thinking || g.result || g.turn !== you) return;
    const i = view(cell);
    const p = g.board[i];
    const mine = p && (p === p.toUpperCase() ? "w" : "b") === you;
    if (picked !== null) {
      const ms = chess.legal(g).filter((m) => m.from === picked && m.to === i);
      if (ms.length) {
        if (ms.length > 1) {
          promoFor = { from: picked, to: i };
          promo.hidden = false;
          promo.querySelector("button")?.focus();
          return;
        }
        go(ms[0]);
        return;
      }
    }
    picked = mine ? i : null;
    paint();
  }
  function paint() {
    const targets = new Set(picked === null ? [] : chess.legal(g).filter((m) => m.from === picked).map((m) => m.to));
    const last = history.length ? diff(history[history.length - 1].board, g.board) : [];
    const check = !g.result && chess.inCheck(g) ? chess.kingAt(g.board, g.turn) : -1;
    squares.forEach((s, cell) => {
      const i = view(cell);
      const p = g.board[i];
      s.textContent = p ? GLYPH[p] : "";
      s.dataset.white = String(!!p && p === p.toUpperCase());
      s.dataset.picked = String(picked === i);
      s.dataset.target = String(targets.has(i));
      s.dataset.last = String(last.includes(i));
      s.dataset.check = String(i === check);
      s.setAttribute("aria-label", `${chess.square(i)}${p ? `, ${p === p.toUpperCase() ? "white" : "black"} ${PIECE[p.toLowerCase()]}` : ""}${targets.has(i) ? ", can move here" : ""}`);
    });
    const r = g.result;
    status.textContent = r
      ? r.winner
        ? `${r.winner === you ? "you win" : "the computer wins"}: ${r.why}`
        : `a draw: ${r.why}`
      : thinking
        ? "the computer's thinking…"
        : g.turn === you
          ? `your move${check >= 0 ? " (check)" : ""}`
          : "";
    undo.disabled = thinking || !history.length;
  }
  const diff = (a: string[], b: string[]) => a.map((p, i) => (p !== b[i] ? i : -1)).filter((i) => i >= 0);
  fresh();
}

export function mountReversi(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("boardApp", "revApp");
  let g = rev.start();
  const you: rev.Side = 1;
  let thinking = false;
  const tools = el("div", "appTools");
  const hints = el("label", "appCheck");
  const hint = el("input");
  hint.type = "checkbox";
  hint.checked = true;
  hint.addEventListener("change", () => paint());
  hints.append(hint, el("span", "", "show moves"));
  tools.append(
    button("appBtn", "new game", () => {
      g = rev.start();
      paint();
    }),
    hints,
  );
  const status = el("p", "boardStatus");
  status.setAttribute("aria-live", "polite");
  const host = el("div", "boardGrid");
  const wrap = el("div", "boardWrap");
  wrap.append(host);
  body.append(tools, status, wrap);
  const squares = grid(host, (i) => {
    if (thinking || g.over || g.turn !== you) return;
    const n = rev.play(g, i);
    if (!n) return;
    g = n;
    paint();
    computer();
  });
  function computer() {
    if (g.over || g.turn === you) return;
    thinking = true;
    paint();
    window.setTimeout(() => {
      const i = rev.computer(g);
      thinking = false;
      if (i !== null) g = rev.play(g, i) ?? g;
      paint();
      // it goes again if you have to pass
      computer();
    }, 450);
  }
  function paint() {
    const legal = new Set(!thinking && g.turn === you && hint.checked ? rev.moves(g) : []);
    squares.forEach((s, i) => {
      const v = g.board[i];
      s.textContent = "";
      s.dataset.disc = v === 1 ? "dark" : v === 2 ? "light" : "";
      s.dataset.target = String(legal.has(i));
      s.setAttribute("aria-label", `${"abcdefgh"[i % 8]}${8 - Math.floor(i / 8)}${v ? (v === 1 ? ", dark" : ", light") : legal.has(i) ? ", you can play here" : ""}`);
    });
    const { dark, light } = rev.count(g);
    status.textContent = g.over
      ? `${dark > light ? "you win" : dark < light ? "the computer wins" : "a draw"}: ${dark}–${light}`
      : `you (dark) ${dark} · computer ${light}${thinking ? " · thinking…" : g.passed && g.turn === you ? " · the computer had to pass" : ""}`;
  }
  paint();
}
