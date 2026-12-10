// chess and reversi against the computer. click a piece then a square
// (chess), or a square (reversi); arrow keys move round the board and enter
// picks. playing at a table against someone is in a later step: these use
// the same rules (shared/), which the server will check.

import * as chess from "../../../../shared/chess";
import * as rev from "../../../../shared/reversi";
import { tableGame } from "../../os/tablegame";
import { button, el, type AppCtx } from "../ui";

// playing someone at your table: join, wait, leave. says what's going on,
// or null once a game of this kind is on (the board says whose turn it is)
function tableControls(kind: "chess" | "reversi") {
  const box = el("div", "appTools");
  const join = button("appBtn", "join", () => tableGame.send({ a: "join", kind }));
  const leave = button("appBtn", "leave", () => tableGame.send({ a: "leave" }));
  box.append(join, leave);
  return {
    el: box,
    paint(): string | null {
      const s = tableGame.state;
      const side = tableGame.side();
      join.hidden = leave.hidden = true;
      if (!tableGame.seated) return "sit down at a table to play someone there.";
      const other = s.kind && s.kind !== kind && (s.players.length > 0 || s.game);
      const over = s.game && (kind === "chess" ? !!s.game.result : !!s.game.over);
      if (other && !over) return `this table's playing ${s.kind}.`;
      if (s.kind === kind && s.game) {
        leave.hidden = side < 0 || !!over;
        join.hidden = !over;
        join.textContent = "play again";
        return over ? s.note || "game over." : null;
      }
      if (side >= 0) {
        leave.hidden = false;
        return "waiting for someone at your table to join…";
      }
      join.hidden = false;
      const asking = s.kind === kind ? s.players.find((p) => p) : null;
      join.textContent = asking ? `play ${asking.name}` : `start a game here`;
      return asking ? `${asking.name} wants to play.` : "nobody's playing at your table.";
    },
  };
}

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
  let atTable = false;

  const tools = el("div", "appTools");
  const table = tableControls("chess");
  const mode = button("appBtn", "vs the computer", () => {
    atTable = !atTable;
    mode.textContent = atTable ? "at your table" : "vs the computer";
    for (const x of solo) x.hidden = atTable;
    table.el.hidden = !atTable;
    picked = null;
    if (atTable) {
      history = [];
      if (tableGame.seated) tableGame.send({ a: "look" });
    } else fresh();
    paint();
  });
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
    if (atTable) return tableGame.send({ a: "resign" });
    history.push(g);
    g = chess.resign(g, you);
    paint();
  });
  const solo = [button("appBtn", "new game", fresh), side, level, undo];
  tools.append(mode, ...solo, resign);
  table.el.hidden = true;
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
  body.append(tools, table.el, status, wrap, promo);
  const squares = grid(host, pick);
  // what the table's game looks like now
  tableGame.on(() => {
    if (!atTable) return;
    const s = tableGame.state;
    const next = s.kind === "chess" && s.game ? ({ ...s.game, seen: {} } as chess.Game) : chess.start();
    if (next.board.join() !== g.board.join()) history = [g];
    g = next;
    you = tableGame.side() === 1 ? "b" : "w";
    picked = null;
    paint();
  });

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
    if (atTable) {
      tableGame.send({ a: "move", from: m.from, to: m.to, promo: m.promo });
      picked = null;
      return;
    }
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
    if (atTable && (tableGame.side() < 0 || tableGame.state.kind !== "chess")) return;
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
    const said = atTable ? table.paint() : null;
    resign.hidden = atTable && (tableGame.side() < 0 || !!r || !tableGame.state.game);
    if (atTable) {
      undo.disabled = true;
      status.textContent = said ?? (g.turn === you ? `your move, as ${you === "w" ? "white" : "black"}${check >= 0 ? " (check)" : ""}` : tableGame.side() < 0 ? `watching: ${g.turn === "w" ? "white" : "black"} to move` : `their move${tableGame.state.note ? ` · ${tableGame.state.note}` : ""}`);
      return;
    }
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
  let you: rev.Side = 1;
  let thinking = false;
  let atTable = false;
  const tools = el("div", "appTools");
  const table = tableControls("reversi");
  table.el.hidden = true;
  const hints = el("label", "appCheck");
  const hint = el("input");
  hint.type = "checkbox";
  hint.checked = true;
  hint.addEventListener("change", () => paint());
  hints.append(hint, el("span", "", "show moves"));
  const fresh = button("appBtn", "new game", () => {
    g = rev.start();
    paint();
  });
  const resign = button("appBtn", "resign", () => tableGame.send({ a: "resign" }));
  const mode = button("appBtn", "vs the computer", () => {
    atTable = !atTable;
    mode.textContent = atTable ? "at your table" : "vs the computer";
    fresh.hidden = atTable;
    table.el.hidden = !atTable;
    if (atTable) {
      if (tableGame.seated) tableGame.send({ a: "look" });
      sync();
    } else {
      you = 1;
      g = rev.start();
    }
    paint();
  });
  tools.append(mode, fresh, resign, hints);
  const status = el("p", "boardStatus");
  status.setAttribute("aria-live", "polite");
  const host = el("div", "boardGrid");
  const wrap = el("div", "boardWrap");
  wrap.append(host);
  body.append(tools, table.el, status, wrap);
  const squares = grid(host, (i) => {
    if (thinking || g.over || g.turn !== you) return;
    if (atTable) {
      if (tableGame.side() >= 0 && tableGame.state.kind === "reversi" && rev.flips(g.board, i, you).length) tableGame.send({ a: "move", at: i });
      return;
    }
    const n = rev.play(g, i);
    if (!n) return;
    g = n;
    paint();
    computer();
  });
  function sync() {
    const s = tableGame.state;
    g = s.kind === "reversi" && s.game ? (s.game as rev.Game) : rev.start();
    you = tableGame.side() === 1 ? 2 : 1;
  }
  tableGame.on(() => {
    if (!atTable) return;
    sync();
    paint();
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
    const playing = !atTable || (tableGame.side() >= 0 && tableGame.state.kind === "reversi" && !!tableGame.state.game);
    const legal = new Set(playing && !thinking && g.turn === you && hint.checked ? rev.moves(g) : []);
    squares.forEach((s, i) => {
      const v = g.board[i];
      s.textContent = "";
      s.dataset.disc = v === 1 ? "dark" : v === 2 ? "light" : "";
      s.dataset.target = String(legal.has(i));
      s.setAttribute("aria-label", `${"abcdefgh"[i % 8]}${8 - Math.floor(i / 8)}${v ? (v === 1 ? ", dark" : ", light") : legal.has(i) ? ", you can play here" : ""}`);
    });
    const { dark, light } = rev.count(g);
    if (atTable) {
      const said = table.paint();
      resign.hidden = !playing || g.over;
      const mine = you === 1 ? "dark" : "light";
      status.textContent = said ?? `dark ${dark} · light ${light} · ${tableGame.side() < 0 ? `watching` : g.turn === you ? `your move (${mine})` : "their move"}${tableGame.state.note ? ` · ${tableGame.state.note}` : ""}`;
      return;
    }
    resign.hidden = true;
    status.textContent = g.over
      ? `${dark > light ? "you win" : dark < light ? "the computer wins" : "a draw"}: ${dark}–${light}`
      : `you (dark) ${dark} · computer ${light}${thinking ? " · thinking…" : g.passed && g.turn === you ? " · the computer had to pass" : ""}`;
  }
  paint();
}
