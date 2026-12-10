import test from "node:test";
import assert from "node:assert/strict";
import { createTableGames } from "../server/tablegames.mjs";

const names = { 1: "ana", 2: "bo", 3: "cy" };
const make = () => createTableGames({ nameOf: (id) => names[id] ?? "someone" });
const sq = (s) => (8 - Number(s[1])) * 8 + "abcdefgh".indexOf(s[0]);

test("table chess: two join, only the side to move can move, and only legally", () => {
  const t = make();
  assert.equal(t.join("a", 1, "chess"), true);
  assert.equal(t.join("a", 1, "chess"), false, "no joining twice");
  assert.equal(t.join("a", 2, "reversi"), false, "the table is set for chess");
  assert.equal(t.join("a", 2, "chess"), true);
  assert.equal(t.join("a", 3, "chess"), false, "two at most");
  const s = t.state("a");
  const white = s.players[0].id;
  const black = s.players[1].id;
  assert.equal(t.move("a", black, { from: sq("e7"), to: sq("e5") }), false, "not black's turn");
  assert.equal(t.move("a", 3, { from: sq("e2"), to: sq("e4") }), false, "not playing");
  assert.equal(t.move("a", white, { from: sq("e2"), to: sq("e5") }), false, "not a move");
  assert.equal(t.move("a", white, { from: "12", to: sq("e4") }), false);
  assert.equal(t.move("a", white, { from: sq("e2"), to: sq("e4") }), true);
  assert.equal(t.state("a").game.turn, "b");
  assert.equal(t.state("a").game.seen, undefined, "positions seen stay on the server");
  // fool's mate, from the side that's moving
  const play = (who, a, b) => t.move("a", who, { from: sq(a), to: sq(b) });
  // reset with a new table for a clean mate
  const u = make();
  u.join("b", 1, "chess");
  u.join("b", 2, "chess");
  const [w, b] = u.state("b").players.map((p) => p.id);
  const m = (who, a, c) => assert.equal(u.move("b", who, { from: sq(a), to: sq(c) }), true);
  m(w, "f2", "f3");
  m(b, "e7", "e5");
  m(w, "g2", "g4");
  m(b, "d8", "h4");
  assert.deepEqual(u.state("b").game.result, { winner: "b", why: "checkmate" });
  assert.match(u.state("b").note, /won: checkmate/);
  assert.equal(u.move("b", w, { from: sq("a2"), to: sq("a3") }), false, "over");
  // a finished game makes way for a new one
  assert.equal(u.join("b", 3, "reversi"), true);
  void play;
});

test("table reversi: moves checked, resigning and leaving end it", () => {
  const t = make();
  t.join("c", 1, "reversi");
  t.join("c", 2, "reversi");
  const [dark, light] = t.state("c").players.map((p) => p.id);
  assert.equal(t.move("c", light, { at: 19 }), false);
  assert.equal(t.move("c", dark, { at: 0 }), false);
  assert.equal(t.move("c", dark, { at: 19 }), true);
  assert.equal(t.resign("c", 3), false);
  assert.equal(t.resign("c", light), true);
  assert.equal(t.state("c").game.over, true);
  const u = make();
  u.join("d", 1, "reversi");
  u.join("d", 2, "reversi");
  assert.deepEqual(u.leave(1), ["d"]);
  assert.equal(u.state("d").game.over, true);
  assert.match(u.state("d").note, /ana left/);
  u.leave(2);
  assert.equal(u.state("d").kind, null, "empty tables are cleared");
  // waiting alone and leaving takes the offer down
  u.join("e", 1, "chess");
  u.leave(1);
  assert.equal(u.state("e").kind, null);
});
