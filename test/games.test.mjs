import test from "node:test";
import assert from "node:assert/strict";
import { chord, flag, flagsLeft, neighbours, newBoard, open, SIZES } from "../src/laptop/apps/games/mines.ts";
import { computer, count, flips, moves, play, start } from "../shared/reversi.ts";

// a predictable random, for laying mines
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test("mines: the first click is never a mine, and opens an area", () => {
  for (let seed = 1; seed < 40; seed++) {
    const b = newBoard(SIZES.small);
    open(b, 40, 1000, seeded(seed));
    assert.equal(b.state === "lost", false);
    assert.equal(b.cells.filter((c) => c.mine).length, 10);
    assert.ok(neighbours(b.size, 40).every((i) => !b.cells[i].mine));
    assert.ok(b.cells.filter((c) => c.open).length >= 9);
  }
});

test("mines: flags, chords, losing and winning", () => {
  const b = newBoard(SIZES.small);
  open(b, 0, 1000, seeded(7));
  const mines = b.cells.map((c, i) => (c.mine ? i : -1)).filter((i) => i >= 0);
  flag(b, mines[0]);
  assert.equal(flagsLeft(b), 9);
  // a flagged square doesn't open
  open(b, mines[0]);
  assert.equal(b.state, "playing");
  // open every safe square: won
  b.cells.forEach((c, i) => !c.mine && open(b, i, 2000));
  assert.equal(b.state, "won");
  const l = newBoard(SIZES.small);
  open(l, 0, 1000, seeded(7));
  const m = l.cells.findIndex((c) => c.mine);
  open(l, m, 3000);
  assert.equal(l.state, "lost");
  assert.ok(l.cells.filter((c) => c.mine).every((c) => c.open));
  // chording a number with the right flags opens round it
  const c = newBoard(SIZES.small);
  open(c, 0, 1000, seeded(11));
  const n = c.cells.findIndex((x) => x.open && x.near === 1);
  const mine = neighbours(c.size, n).find((j) => c.cells[j].mine);
  flag(c, mine);
  chord(c, n);
  assert.ok(neighbours(c.size, n).every((j) => c.cells[j].open || c.cells[j].flag));
});

test("reversi: the opening, flips, no wrapping round the edge", () => {
  const g = start();
  assert.deepEqual(moves(g).sort((a, b) => a - b), [19, 26, 37, 44]);
  assert.deepEqual(flips(g.board, 19, 1), [27]);
  const g2 = play(g, 19);
  assert.deepEqual(count(g2), { dark: 4, light: 1 });
  assert.equal(g2.turn, 2);
  assert.equal(play(g2, 0), null);
  assert.equal(play(g2, 1.5), null);
  // a line that would wrap from the right edge to the next row doesn't count
  const b = Array(64).fill(0);
  b[7] = 2;
  b[8] = 1;
  assert.deepEqual(flips(b, 6, 1), []);
});

test("reversi: passing and the end, and the computer only plays legal moves", () => {
  let g = start();
  let turns = 0;
  const r = seeded(3);
  while (!g.over && turns < 200) {
    const i = computer(g, r);
    assert.ok(moves(g).includes(i));
    g = play(g, i);
    turns++;
  }
  assert.ok(g.over);
  const { dark, light } = count(g);
  assert.ok(dark + light <= 64 && dark + light > 4);
});

import * as chess from "../shared/chess.ts";

// "e2e4" → a move (with a promotion letter on the end if there is one)
const sq = (s) => (8 - Number(s[1])) * 8 + "abcdefgh".indexOf(s[0]);
const mv = (s) => ({ from: sq(s.slice(0, 2)), to: sq(s.slice(2, 4)), promo: s[4] });
const line = (moves, g = chess.start()) => {
  for (const s of moves.split(" ")) {
    const n = chess.play(g, mv(s));
    assert.ok(n, `illegal: ${s}`);
    g = n;
  }
  return g;
};
// counting every position a few moves deep: known numbers for the start
const perft = (g, d) => (d === 0 ? 1 : chess.legal(g).reduce((n, m) => n + perft(chess.play(g, m) ?? g, d - 1), 0));

test("chess: the right number of moves from the start (perft 1-3)", () => {
  const g = chess.start();
  assert.equal(chess.legal(g).length, 20);
  assert.equal(perft(g, 2), 400);
  assert.equal(perft(g, 3), 8902);
});

test("chess: fool's mate, and illegal moves refused", () => {
  const g = line("f2f3 e7e5 g2g4 d8h4");
  assert.deepEqual(g.result, { winner: "b", why: "checkmate" });
  assert.equal(chess.play(chess.start(), mv("e2e5")), null);
  assert.equal(chess.play(chess.start(), mv("e7e5")), null);
  assert.equal(chess.play(chess.start(), { from: 1.5, to: 2 }), null);
});

test("chess: castling, and not through check", () => {
  let g = line("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1");
  assert.equal(g.board[sq("g1")], "K");
  assert.equal(g.board[sq("f1")], "R");
  assert.equal(g.castle, "kq");
  // a bishop on c5 watching f2 doesn't stop castling; one on a6 attacking f1 does
  g = line("e2e4 e7e5 g1f3 b7b6 f1e2 c8a6 e2d3 a6d3");
  // the bishop that would cross f1 is gone; f1 is now attacked from d3: no castling
  assert.equal(chess.play(line("c2d3", g), mv("e8c8")), null);
});

test("chess: en passant and promotion", () => {
  let g = line("e2e4 a7a6 e4e5 d7d5 e5d6");
  assert.equal(g.board[sq("d5")], "");
  assert.equal(g.board[sq("d6")], "P");
  g = line("h2h4 g7g5 h4g5 h7h6 g5h6 a7a6 h6h7 a6a5 h7g8n");
  assert.equal(g.board[sq("g8")], "N");
  // no letter: a queen
  g = line("h2h4 g7g5 h4g5 h7h6 g5h6 a7a6 h6h7 a6a5 h7g8");
  assert.equal(g.board[sq("g8")], "Q");
});

test("chess: stalemate, repetition, and the computer plays legal moves", () => {
  // white: king f7, queen g6? black king h8 to move: stalemate after queen to g6
  const g = chess.start();
  g.board = Array(64).fill("");
  g.board[sq("h8")] = "k";
  g.board[sq("f7")] = "K";
  g.board[sq("g5")] = "Q";
  g.castle = "";
  const s = chess.play(g, mv("g5g6"));
  assert.deepEqual(s.result, { winner: null, why: "stalemate" });
  const r = line("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8");
  assert.equal(r.result?.why, "repetition");
  let c = chess.start();
  for (let i = 0; i < 6; i++) {
    const m = chess.computer(c, 1);
    assert.ok(chess.legal(c).some((x) => x.from === m.from && x.to === m.to));
    c = chess.play(c, m);
  }
});

import * as k from "../src/laptop/apps/games/klondike.ts";

test("klondike: the deal, and every card once", () => {
  const d = k.deal(1, seeded(5));
  assert.deepEqual(d.tab.map((p) => p.cards.length), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(d.stock.length, 24);
  const all = [...d.stock, ...d.tab.flatMap((p) => p.cards)].sort((a, b) => a - b);
  assert.deepEqual(all, Array.from({ length: 52 }, (_, i) => i));
});

test("klondike: what goes where", () => {
  const d = { stock: [], waste: [], found: [[], [], [], []], tab: Array.from({ length: 7 }, () => ({ cards: [], up: 0 })), draw: 1, moves: 0 };
  // ace of spades (0) on an empty foundation; two of spades (1) after it
  d.waste = [1, 0];
  let n = k.toFoundation(d, { at: "waste" });
  assert.deepEqual(n.found[0], [0]);
  n = k.toFoundation(n, { at: "waste" });
  assert.deepEqual(n.found[0], [0, 1]);
  // only a king goes in an empty column
  const kd = { ...d, waste: [12], found: [[], [], [], []] };
  assert.ok(k.move(kd, { at: "waste" }, { at: "tab", i: 0 }));
  assert.equal(k.move({ ...d, waste: [11] }, { at: "waste" }, { at: "tab", i: 0 }), null);
  // red on black, one lower: 9 of hearts (13+8=21) on 10 of spades (9)
  const t = { ...d, tab: d.tab.map((p, i) => (i === 0 ? { cards: [5, 9], up: 1 } : i === 1 ? { cards: [21], up: 1 } : p)) };
  const m = k.move(t, { at: "tab", i: 1 }, { at: "tab", i: 0 });
  assert.deepEqual(m.tab[0], { cards: [5, 9, 21], up: 2 });
  assert.deepEqual(m.tab[1], { cards: [], up: 0 });
  // moving a run uncovers the card beneath, face up
  const r = k.move(m, { at: "tab", i: 0, n: 2 }, { at: "tab", i: 1 });
  assert.equal(r, null, "a 10 can't go in an empty column");
  // black on black isn't allowed: 9 of spades (8) on 10 of spades (9)
  const bb = { ...d, tab: d.tab.map((p, i) => (i === 0 ? { cards: [9], up: 1 } : i === 1 ? { cards: [8], up: 1 } : p)) };
  assert.equal(k.move(bb, { at: "tab", i: 1 }, { at: "tab", i: 0 }), null);
  // a face-down card can't be lifted
  assert.equal(k.move(t, { at: "tab", i: 0, n: 2 }, { at: "tab", i: 2 }), null);
});

test("klondike: the stock turns over, and a finished game finishes itself", () => {
  let d = k.deal(3, seeded(9));
  d = k.flip(d);
  assert.equal(d.waste.length, 3);
  for (let i = 0; i < 7; i++) d = k.flip(d);
  assert.equal(d.stock.length + d.waste.length, 24);
  // all face up, nothing in the stock: finish puts everything away
  const tab = Array.from({ length: 7 }, () => ({ cards: [], up: 0 }));
  for (let s = 0; s < 4; s++) for (let r = 12; r >= 0; r--) tab[s].cards.push(s * 13 + r);
  tab.forEach((p) => (p.up = p.cards.length));
  const f = { stock: [], waste: [], found: [[], [], [], []], tab, draw: 1, moves: 0 };
  assert.ok(k.solvable(f));
  assert.ok(k.won(k.finish(f)));
});
