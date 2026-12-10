import test from "node:test";
import assert from "node:assert/strict";
import { cascade, drop, front, nextUp, raise, toFrac, toPx, validFrac } from "../src/laptop/os/geometry.ts";

const desk = { w: 800, h: 500 };
const min = { w: 240, h: 160 };

test("fractions become pixels inside the desktop", () => {
  assert.deepEqual(toPx({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, desk, min), { x: 80, y: 50, w: 400, h: 250 });
  // pushed back in from off the right and bottom edges
  assert.deepEqual(toPx({ x: 0.9, y: 0.95, w: 0.5, h: 0.5 }, desk, min), { x: 400, y: 250, w: 400, h: 250 });
  // never smaller than the minimum…
  assert.deepEqual(toPx({ x: 0, y: 0, w: 0.1, h: 0.1 }, desk, min), { x: 0, y: 0, w: 240, h: 160 });
  // …unless the desktop itself is smaller (a phone)
  assert.deepEqual(toPx({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, { w: 200, h: 120 }, min), { x: 0, y: 0, w: 200, h: 120 });
});

test("pixels to fractions and back keep the same place", () => {
  const p = { x: 123, y: 45, w: 321, h: 210 };
  assert.deepEqual(toPx(toFrac(p, desk), desk, min), p);
});

test("stored rects are checked", () => {
  assert.equal(validFrac(null), null);
  assert.equal(validFrac({ x: 0, y: 0, w: "1", h: 1 }), null);
  assert.equal(validFrac({ x: 0, y: 0, w: 0.01, h: 0.5 }), null);
  assert.equal(validFrac({ x: NaN, y: 0, w: 0.5, h: 0.5 }), null);
  assert.deepEqual(validFrac({ x: -3, y: 9, w: 0.5, h: 2 }), { x: 0, y: 1, w: 0.5, h: 1 });
});

test("new windows cascade", () => {
  const a = cascade({ w: 0.5, h: 0.5 }, 0);
  const b = cascade({ w: 0.5, h: 0.5 }, 1);
  assert.ok(b.x > a.x && b.y > a.y);
  assert.deepEqual(cascade({ w: 0.5, h: 0.5 }, 6), a);
});

test("stacking: raise, drop, front, next", () => {
  let order = ["music", "timer", "games"];
  order = raise(order, "music");
  assert.deepEqual(order, ["timer", "games", "music"]);
  assert.equal(front(order, () => false), "music");
  assert.equal(front(order, (id) => id === "music"), "games");
  assert.equal(front([], () => false), null);
  assert.equal(nextUp(order, () => false), "timer");
  assert.equal(nextUp(["a"], () => false), null);
  assert.deepEqual(drop(order, "timer"), ["games", "music"]);
});
