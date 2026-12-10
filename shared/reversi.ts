// reversi's rules, shared by the laptop (against the computer) and, later, the
// server (at a table, where it checks every move). plain functions, no imports.
//
// the board is 64 squares, row by row from the top left: 0 empty, 1 dark
// (moves first), 2 light.

export type Side = 1 | 2;
export type Game = { board: number[]; turn: Side; over: boolean; passed: boolean };

const DIRS = [-9, -8, -7, -1, 1, 7, 8, 9];
const other = (s: Side): Side => (s === 1 ? 2 : 1);

export function start(): Game {
  const board = Array(64).fill(0);
  board[27] = 2;
  board[36] = 2;
  board[28] = 1;
  board[35] = 1;
  return { board, turn: 1, over: false, passed: false };
}

// the squares a move at i would turn over, for this side
export function flips(board: number[], i: number, side: Side): number[] {
  if (i < 0 || i > 63 || board[i] !== 0) return [];
  const out: number[] = [];
  for (const d of DIRS) {
    const line: number[] = [];
    let j = i;
    for (;;) {
      const col = j % 8;
      j += d;
      // walking off the left or right edge wraps a row: stop
      if (j < 0 || j > 63 || Math.abs((j % 8) - col) > 1) break;
      if (board[j] === other(side)) line.push(j);
      else {
        if (board[j] === side && line.length) out.push(...line);
        break;
      }
    }
  }
  return out;
}

export const moves = (g: Game, side: Side = g.turn) => g.board.map((_, i) => i).filter((i) => flips(g.board, i, side).length > 0);

// play at i, or null if that isn't a move. a side with no move passes by itself
export function play(g: Game, i: number): Game | null {
  if (g.over || !Number.isInteger(i)) return null;
  const f = flips(g.board, i, g.turn);
  if (!f.length) return null;
  const board = [...g.board];
  board[i] = g.turn;
  for (const j of f) board[j] = g.turn;
  let next: Game = { board, turn: other(g.turn), over: false, passed: false };
  if (!moves(next).length) {
    if (moves(next, g.turn).length) next = { ...next, turn: g.turn, passed: true };
    else next = { ...next, over: true };
  }
  return next;
}

export const count = (g: Game) => ({ dark: g.board.filter((v) => v === 1).length, light: g.board.filter((v) => v === 2).length });

// the computer: corners first, never next to an empty corner if it can help
// it, then whatever turns over most, with a little chance in it
const WEIGHT = [
  100, -20, 10, 5, 5, 10, -20, 100, -20, -40, -2, -2, -2, -2, -40, -20, 10, -2, 1, 1, 1, 1, -2, 10, 5, -2, 1, 0, 0, 1, -2, 5, 5, -2, 1, 0, 0, 1, -2, 5, 10, -2, 1, 1, 1, 1, -2, 10, -20, -40, -2, -2, -2, -2, -40, -20, 100, -20, 10, 5, 5, 10, -20, 100,
];
export function computer(g: Game, rand: () => number = Math.random): number | null {
  const options = moves(g);
  if (!options.length) return null;
  let best = options[0];
  let score = -Infinity;
  for (const i of options) {
    const after = play(g, i)!;
    // how good the board looks for the mover, minus the reply it allows
    const mine = after.board.reduce((n, v, j) => n + (v === g.turn ? WEIGHT[j] : v ? -WEIGHT[j] : 0), 0);
    const replies = after.turn === g.turn ? 0 : moves(after).length;
    const s = mine - replies * 3 + rand() * 4;
    if (s > score) {
      score = s;
      best = i;
    }
  }
  return best;
}
