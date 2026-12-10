import test from "node:test";
import assert from "node:assert/strict";
import { planClaim, titleFor, PRICES } from "../server/economy.mjs";

test("titles: days or minutes earn a rung", () => {
  assert.equal(titleFor(0, 0), "new-face");
  assert.equal(titleFor(2, 0), "visitor");
  assert.equal(titleFor(0, 45), "visitor");
  assert.equal(titleFor(5, 0), "regular");
  assert.equal(titleFor(0, 4000), "furniture");
});

test("carry-over: capped at 300 aura in all", () => {
  const p = planClaim({ balance: 99999, owned: [] });
  assert.equal(p.aura, 300);
  assert.deepEqual(p.owned, []);
});

test("carry-over: specials come first, cheapest first, while they fit", () => {
  // 60 + 240 = 300 fits; hunting hat (180) doesn't fit after cat-ears + ushanka
  const p = planClaim({ balance: 0, owned: ["suit", "cat-ears"] });
  assert.deepEqual(p.owned, ["cat-ears", "suit"]);
  assert.equal(p.aura, 0);
  const q = planClaim({ balance: 1000, owned: ["hunting-hat", "cat-ears", "ushanka"] });
  // cheapest first: cat-ears 60, ushanka 140 (200), hunting-hat 180 would be 380 > 300
  assert.deepEqual(q.owned, ["cat-ears", "ushanka"]);
  assert.equal(q.aura, 100);
});

test("carry-over: worth never exceeds what was there", () => {
  const p = planClaim({ balance: 10, owned: [] });
  assert.equal(p.aura, 10);
  const q = planClaim({ balance: 0, owned: ["cat-ears"] });
  assert.deepEqual(q.owned, ["cat-ears"]);
  assert.equal(q.aura, 0);
});

test("carry-over: junk is ignored", () => {
  const p = planClaim({ balance: -50, owned: ["crown", 7, null, "cat-ears", "cat-ears"], days: 1e9, minutes: "lots" });
  assert.deepEqual(p.owned, ["cat-ears"]);
  assert.equal(p.aura, 0);
  assert.equal(p.days, 5);
  assert.equal(p.minutes, 0);
  assert.deepEqual(planClaim(null), { owned: [], aura: 0, days: 0, minutes: 0 });
  assert.deepEqual(planClaim({ balance: NaN, owned: "suit" }), { owned: [], aura: 0, days: 0, minutes: 0 });
});

test("prices come from shared/aura.json", () => {
  assert.equal(PRICES.get("suit"), 240);
  assert.equal(PRICES.has("crown"), false);
});
