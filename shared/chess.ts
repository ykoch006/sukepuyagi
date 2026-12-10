// chess rules, shared by the laptop (against the computer) and, later, the
// server (at a table, where it checks every move). plain functions, no imports.
//
// the board is 64 squares from a8 (0) to h1 (63), row by row. pieces are
// letters: PNBRQK white, pnbrqk black, "" empty. a move is from, to, and the
// piece a pawn becomes when it reaches the last row.

export type Color = "w" | "b";
export type Move = { from: number; to: number; promo?: "q" | "r" | "b" | "n" };
export type Game = {
  board: string[];
  turn: Color;
  // castling still allowed: K Q (white), k q (black)
  castle: string;
  // the square a pawn can be taken on en passant, or -1
  ep: number;
  // half-moves since a capture or a pawn move (fifty-move rule)
  quiet: number;
  // positions seen, for threefold repetition
  seen: Record<string, number>;
  result: null | { winner: Color | null; why: "checkmate" | "stalemate" | "fifty moves" | "repetition" | "material" | "resigned" };
};

const START = "rnbqkbnrpppppppp" + "".padEnd(32, ".") + "PPPPPPPPRNBQKBNR";
const colorOf = (p: string): Color | null => (!p ? null : p === p.toUpperCase() ? "w" : "b");
const enemy = (c: Color): Color => (c === "w" ? "b" : "w");
const rc = (i: number) => [Math.floor(i / 8), i % 8];
const at = (r: number, c: number) => (r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1);
export const square = (i: number) => "abcdefgh"[i % 8] + (8 - Math.floor(i / 8));

const key = (g: Pick<Game, "board" | "turn" | "castle" | "ep">) => `${g.board.map((p) => p || ".").join("")}${g.turn}${g.castle}${g.ep}`;

export function start(): Game {
  const board = [...START].map((p) => (p === "." ? "" : p));
  const g: Game = { board, turn: "w", castle: "KQkq", ep: -1, quiet: 0, seen: {}, result: null };
  g.seen[key(g)] = 1;
  return g;
}

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

// is square i attacked by side `by`?
export function attacked(board: string[], i: number, by: Color): boolean {
  const [r, c] = rc(i);
  const is = (j: number, kinds: string) => j >= 0 && colorOf(board[j]) === by && kinds.includes(board[j].toLowerCase());
  // pawns attack diagonally forwards (white upwards: towards row 0)
  const pr = by === "w" ? r + 1 : r - 1;
  if (is(at(pr, c - 1), "p") || is(at(pr, c + 1), "p")) return true;
  if (KNIGHT.some(([dr, dc]) => is(at(r + dr, c + dc), "n"))) return true;
  if (KING.some(([dr, dc]) => is(at(r + dr, c + dc), "k"))) return true;
  for (const [dirs, kinds] of [
    [ROOK, "rq"],
    [BISHOP, "bq"],
  ] as const)
    for (const [dr, dc] of dirs)
      for (let k = 1; ; k++) {
        const j = at(r + dr * k, c + dc * k);
        if (j < 0) break;
        if (board[j]) {
          if (is(j, kinds)) return true;
          break;
        }
      }
  return false;
}

export const kingAt = (board: string[], c: Color) => board.indexOf(c === "w" ? "K" : "k");
export const inCheck = (g: Pick<Game, "board" | "turn">) => attacked(g.board, kingAt(g.board, g.turn), enemy(g.turn));

// moves that follow how the pieces move, before checking for check
function pseudo(g: Game): Move[] {
  const out: Move[] = [];
  const { board, turn } = g;
  const add = (from: number, to: number) => {
    const p = board[from].toLowerCase();
    const last = rc(to)[0] === (turn === "w" ? 0 : 7);
    if (p === "p" && last) for (const promo of ["q", "r", "b", "n"] as const) out.push({ from, to, promo });
    else out.push({ from, to });
  };
  board.forEach((p, i) => {
    if (colorOf(p) !== turn) return;
    const [r, c] = rc(i);
    const kind = p.toLowerCase();
    if (kind === "p") {
      const dir = turn === "w" ? -1 : 1;
      const one = at(r + dir, c);
      if (one >= 0 && !board[one]) {
        add(i, one);
        const two = at(r + dir * 2, c);
        if (r === (turn === "w" ? 6 : 1) && !board[two]) add(i, two);
      }
      for (const dc of [-1, 1]) {
        const j = at(r + dir, c + dc);
        if (j >= 0 && (colorOf(board[j]) === enemy(turn) || j === g.ep)) add(i, j);
      }
    } else if (kind === "n" || kind === "k") {
      for (const [dr, dc] of kind === "n" ? KNIGHT : KING) {
        const j = at(r + dr, c + dc);
        if (j >= 0 && colorOf(board[j]) !== turn) add(i, j);
      }
      if (kind === "k") {
        // castling: rights kept, squares between empty, not out of, through or into check
        const row = turn === "w" ? 7 : 0;
        const rights = turn === "w" ? g.castle.replace(/[kq]/g, "") : g.castle.replace(/[KQ]/g, "").toUpperCase();
        if (i === at(row, 4) && !attacked(board, i, enemy(turn))) {
          if (rights.includes("K") && !board[at(row, 5)] && !board[at(row, 6)] && !attacked(board, at(row, 5), enemy(turn)) && !attacked(board, at(row, 6), enemy(turn)) && board[at(row, 7)].toLowerCase() === "r")
            out.push({ from: i, to: at(row, 6) });
          if (rights.includes("Q") && !board[at(row, 3)] && !board[at(row, 2)] && !board[at(row, 1)] && !attacked(board, at(row, 3), enemy(turn)) && !attacked(board, at(row, 2), enemy(turn)) && board[at(row, 0)].toLowerCase() === "r")
            out.push({ from: i, to: at(row, 2) });
        }
      }
    } else {
      const dirs = kind === "r" ? ROOK : kind === "b" ? BISHOP : [...ROOK, ...BISHOP];
      for (const [dr, dc] of dirs)
        for (let k = 1; ; k++) {
          const j = at(r + dr * k, c + dc * k);
          if (j < 0 || colorOf(board[j]) === turn) break;
          add(i, j);
          if (board[j]) break;
        }
    }
  });
  return out;
}

// the board after a move (no checks: see play)
function apply(g: Game, m: Move): Game {
  const board = [...g.board];
  const p = board[m.from];
  const kind = p.toLowerCase();
  const capture = !!board[m.to] || (kind === "p" && m.to === g.ep);
  if (kind === "p" && m.to === g.ep) board[m.to + (g.turn === "w" ? 8 : -8)] = "";
  board[m.to] = kind === "p" && m.promo ? (g.turn === "w" ? m.promo.toUpperCase() : m.promo) : p;
  board[m.from] = "";
  // castling moves the rook too
  if (kind === "k" && Math.abs(m.to - m.from) === 2) {
    const right = m.to > m.from;
    const rook = right ? m.from + 3 : m.from - 4;
    board[right ? m.from + 1 : m.from - 1] = board[rook];
    board[rook] = "";
  }
  let castle = g.castle;
  const lose = (sq: number, flags: string) => {
    if (m.from === sq || m.to === sq) castle = castle.replace(new RegExp(`[${flags}]`, "g"), "");
  };
  lose(60, "KQ");
  lose(4, "kq");
  lose(63, "K");
  lose(56, "Q");
  lose(7, "k");
  lose(0, "q");
  const ep = kind === "p" && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : -1;
  return { ...g, board, turn: enemy(g.turn), castle, ep, quiet: capture || kind === "p" ? 0 : g.quiet + 1, result: null };
}

export function legal(g: Game): Move[] {
  if (g.result) return [];
  return pseudo(g).filter((m) => {
    const after = apply(g, m);
    return !attacked(after.board, kingAt(after.board, g.turn), after.turn);
  });
}

// not enough left for anyone to mate: kings alone, or a king and one minor piece
function bare(board: string[]) {
  const rest = board.filter((p) => p && p.toLowerCase() !== "k").map((p) => p.toLowerCase());
  return rest.length === 0 || (rest.length === 1 && (rest[0] === "b" || rest[0] === "n"));
}

// play a move, or null if it isn't legal. the result is filled in when it ends
export function play(g: Game, m: Move): Game | null {
  if (!m || !Number.isInteger(m.from) || !Number.isInteger(m.to)) return null;
  const found = legal(g).find((x) => x.from === m.from && x.to === m.to && (x.promo ?? null) === (m.promo ?? (x.promo ? "q" : null)));
  if (!found) return null;
  const next = apply(g, found);
  const k = key(next);
  next.seen = { ...g.seen, [k]: (g.seen[k] ?? 0) + 1 };
  if (!legal(next).length) next.result = inCheck(next) ? { winner: g.turn, why: "checkmate" } : { winner: null, why: "stalemate" };
  else if (next.quiet >= 100) next.result = { winner: null, why: "fifty moves" };
  else if (next.seen[k] >= 3) next.result = { winner: null, why: "repetition" };
  else if (bare(next.board)) next.result = { winner: null, why: "material" };
  return next;
}

export const resign = (g: Game, who: Color): Game => ({ ...g, result: { winner: enemy(who), why: "resigned" } });

// ── the computer: a small search, a few moves deep, with a little chance ──
const VALUE: Record<string, number> = { p: 100, n: 310, b: 330, r: 500, q: 900, k: 0 };
// pieces are worth a little more in the middle and further up
const centre = (i: number) => {
  const [r, c] = rc(i);
  return 6 - (Math.abs(3.5 - r) + Math.abs(3.5 - c));
};
function evaluate(board: string[], side: Color) {
  let s = 0;
  board.forEach((p, i) => {
    if (!p) return;
    const k = p.toLowerCase();
    let v = VALUE[k] + (k === "k" ? 0 : centre(i) * (k === "p" ? 2 : 3));
    if (k === "p") v += (colorOf(p) === "w" ? 6 - rc(i)[0] : rc(i)[0] - 1) * 6;
    s += colorOf(p) === side ? v : -v;
  });
  return s;
}
function search(g: Game, depth: number, alpha: number, beta: number): number {
  const ms = legal(g);
  if (!ms.length) return inCheck(g) ? -100000 - depth : 0;
  if (depth === 0) return evaluate(g.board, g.turn);
  // captures first: the search cuts off sooner
  ms.sort((a, b) => (g.board[b.to] ? VALUE[g.board[b.to].toLowerCase()] : 0) - (g.board[a.to] ? VALUE[g.board[a.to].toLowerCase()] : 0));
  for (const m of ms) {
    const v = -search(apply(g, m), depth - 1, -beta, -alpha);
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
export function computer(g: Game, depth = 2, rand: () => number = Math.random): Move | null {
  const ms = legal(g);
  if (!ms.length) return null;
  let best = ms[0];
  let score = -Infinity;
  for (const m of ms) {
    const v = -search(apply(g, m), depth, -Infinity, Infinity) + rand() * 8;
    if (v > score) {
      score = v;
      best = m;
    }
  }
  return best;
}
