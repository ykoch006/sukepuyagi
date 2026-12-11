import test from "node:test";
import assert from "node:assert/strict";
import { cleanLook, publicLook } from "../server/clean.mjs";
import { cleanFx, crop43, FX_DEFAULT, MAX_SECONDS, stampLines, timecode } from "../src/camcorder/fx.ts";
import { cleanClipName, extOf } from "../src/camcorder/album.ts";

const base = { skin: "#ecd2be", hair: "#0c0c11", coat: "#1c2130" };

test("a held camcorder goes through; anything else in your hands doesn't", () => {
  assert.equal(cleanLook({ ...base, held: "camcorder" }).held, "camcorder");
  assert.equal(cleanLook({ ...base, held: "chainsaw" }).held, undefined);
  assert.equal(cleanLook({ ...base, held: 1 }).held, undefined);
  // everyone else sees it
  assert.equal(publicLook(cleanLook({ ...base, held: "camcorder" })).held, "camcorder");
});

test("the 4:3 middle of a picture", () => {
  assert.deepEqual(crop43(1600, 900), { sx: 200, sy: 0, sw: 1200, sh: 900 });
  assert.deepEqual(crop43(800, 600), { sx: 0, sy: 0, sw: 800, sh: 600 });
  assert.deepEqual(crop43(400, 800), { sx: 0, sy: 250, sw: 400, sh: 300 });
});

test("pal timecode and the burned-in date", () => {
  assert.equal(timecode(0), "0:00:00:00");
  assert.equal(timecode(1.5), "0:00:01:12");
  assert.equal(timecode(3725.04), "1:02:05:01");
  assert.deepEqual(stampLines(new Date(2026, 11, 1, 9, 5, 7)), ["1 DEC 2026", "9:05:07"]);
  assert.ok(MAX_SECONDS > 0 && MAX_SECONDS <= 120);
});

test("effect settings are cleaned", () => {
  assert.deepEqual(cleanFx(null), FX_DEFAULT);
  assert.deepEqual(cleanFx({ noise: false, strength: 2, bogus: true }), { ...FX_DEFAULT, noise: false });
  assert.equal(cleanFx({ strength: 0.25 }).strength, 0.25);
});

test("album names and file types", () => {
  assert.equal(cleanClipName("  a\n  walk\u0007 home "), "a walk home");
  assert.equal(cleanClipName("x".repeat(80)).length, 60);
  assert.equal(extOf("video/webm"), "webm");
  assert.equal(extOf("video/mp4"), "mp4");
  assert.equal(extOf("image/jpeg"), "jpg");
});
