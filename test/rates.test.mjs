import test from "node:test";
import assert from "node:assert/strict";
import { frameRates } from "../src/laptop/os/rates.ts";

const base = { fps: "max", bgFps: "8", fullFps: "15", lowPower: false };

test("the defaults: as fast as the screen, 8 in the background", () => {
  assert.deepEqual(frameRates(base, false), { focused: Infinity, background: 8 });
});

test("a fullscreen laptop slows the café behind it, unless set to the same", () => {
  assert.deepEqual(frameRates(base, true), { focused: 15, background: 8 });
  assert.deepEqual(frameRates({ ...base, fullFps: "same" }, true), { focused: Infinity, background: 8 });
  assert.deepEqual(frameRates({ ...base, fps: "20", fullFps: "same" }, true), { focused: 20, background: 8 });
  // never faster than the focused cap
  assert.deepEqual(frameRates({ ...base, fps: "20", fullFps: "15" }, true).focused, 15);
});

test("low power caps everything", () => {
  assert.deepEqual(frameRates({ ...base, lowPower: true }, false), { focused: 30, background: 2 });
  assert.deepEqual(frameRates({ ...base, fps: "20", lowPower: true }, false), { focused: 20, background: 2 });
  assert.deepEqual(frameRates({ ...base, lowPower: true, fullFps: "same" }, true), { focused: 5, background: 2 });
});
