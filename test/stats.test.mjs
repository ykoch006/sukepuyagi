import test from "node:test";
import assert from "node:assert/strict";
import { bump, cleanCounts, hours, KEEP_DAYS, series, sum, total } from "../src/laptop/os/statsdata.ts";

test("stats: counting, and two browsers added together", () => {
  let a = { days: {} };
  a = bump(a, "2026-12-10", "seated");
  a = bump(a, "2026-12-10", "seated");
  a = bump(a, "2026-12-10", "focus", 25);
  let b = bump({ days: {} }, "2026-12-10", "seated", 5);
  b = bump(b, "2026-12-09", "visits");
  const t = total([a, b]);
  assert.equal(t["2026-12-10"].seated, 7);
  assert.equal(t["2026-12-10"].focus, 25);
  assert.equal(t["2026-12-09"].visits, 1);
  const rows = series(t, ["2026-12-08", "2026-12-09", "2026-12-10"]);
  assert.equal(rows[0].seated, 0);
  assert.equal(sum(rows, "seated"), 7);
});

test("stats: only so many days kept, oldest go first", () => {
  let c = { days: {} };
  const start = new Date(2026, 0, 1);
  for (let i = 0; i < KEEP_DAYS + 10; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    c = bump(c, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, "here");
  }
  const keys = Object.keys(c.days).sort();
  assert.equal(keys.length, KEEP_DAYS);
  assert.equal(keys[0], "2026-01-11");
});

test("stats: what's stored is checked", () => {
  const c = cleanCounts({ days: { "2026-12-10": { seated: 3.7, focus: -4, here: "x", visits: 1e9 }, "nope": { seated: 1 }, "2026-12-11": null } });
  assert.deepEqual(c, { days: { "2026-12-10": { here: 0, seated: 3, focus: 0, sessions: 0, visits: 4320 } } });
  assert.deepEqual(cleanCounts(null), { days: {} });
  assert.equal(hours(45), "45 min");
  assert.equal(hours(120), "2 h");
  assert.equal(hours(135), "2 h 15 min");
});
