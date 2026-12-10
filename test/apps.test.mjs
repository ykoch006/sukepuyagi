import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, show } from "../src/laptop/apps/calc.ts";
import { inline, parse, safeHref } from "../src/laptop/apps/markdown.ts";
import { addDays, isDay, isTime, journalId, monthGrid, remindAt } from "../src/laptop/apps/days.ts";

test("calculator: sums, order, brackets, percent, minus", () => {
  assert.equal(evaluate("1+2×3"), 7);
  assert.equal(evaluate("(1+2)×3"), 9);
  assert.equal(evaluate("10÷4"), 2.5);
  assert.equal(evaluate("0.1+0.2"), 0.3);
  assert.equal(evaluate("-3−-2"), -1);
  assert.equal(evaluate("50%×200"), 100);
  assert.equal(evaluate("2*(3+(4-1))"), 12);
  assert.equal(evaluate(".5+1."), 1.5);
});

test("calculator: anything else is null, never run", () => {
  for (const bad of ["", "1+", "(1", "1)", "1/0", "alert(1)", "2**3", "constructor", "1e5", "1..2", "x".repeat(300)]) assert.equal(evaluate(bad), null, bad);
  assert.equal(show(1e13), "1.000000e+13");
  assert.equal(show(42), "42");
});

test("markdown: blocks", () => {
  const b = parse("# title\n\nsome *soft* and **loud** words\nwrapped\n\n- one\n- two\n1. first\n> said\n```\n<b>raw</b>\n```\n---");
  assert.deepEqual(
    b.map((x) => x.t),
    ["h", "p", "ul", "ol", "quote", "pre", "hr"],
  );
  assert.deepEqual(b[1].parts, [
    { t: "text", s: "some " },
    { t: "i", s: "soft" },
    { t: "text", s: " and " },
    { t: "b", s: "loud" },
    { t: "text", s: " words wrapped" },
  ]);
  assert.equal(b[2].items.length, 2);
  assert.equal(b[5].s, "<b>raw</b>");
});

test("markdown: only http and https links; the rest stays text", () => {
  assert.deepEqual(inline("[site](https://example.com)"), [{ t: "a", s: "site", href: "https://example.com/" }]);
  assert.deepEqual(inline("[x](javascript:alert(1))"), [{ t: "text", s: "[x](javascript:alert(1))" }]);
  assert.equal(safeHref("data:text/html,hi"), null);
  assert.equal(safeHref("JaVaScRiPt:alert(1)"), null);
  assert.equal(safeHref("/relative"), null);
  // html is just text in the tree
  assert.deepEqual(inline("<img src=x onerror=alert(1)>"), [{ t: "text", s: "<img src=x onerror=alert(1)>" }]);
});

test("days", () => {
  assert.equal(isDay("2026-02-29"), false);
  assert.equal(isDay("2028-02-29"), true);
  assert.equal(isDay("2026-13-01"), false);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(isTime("23:59"), true);
  assert.equal(isTime("24:00"), false);
  assert.equal(journalId("2026-12-10"), "day-20261210");
  // december 2026 starts on a tuesday: the grid starts monday the 30th of november
  const g = monthGrid(2026, 11);
  assert.equal(g[0][0], "2026-11-30");
  assert.ok(g.every((w) => w.length === 7));
  assert.equal(g.at(-1).includes("2026-12-31"), true);
  const at = remindAt("2026-12-10", "09:30", 15);
  assert.equal(new Date(at).getHours(), 9);
  assert.equal(new Date(at).getMinutes(), 15);
  assert.equal(remindAt("2026-12-10", undefined, 0), null);
});
