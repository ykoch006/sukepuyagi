// the rules for aura and titles, with no storage in them, so they can be
// tested on their own. prices, the title ladder and the carry-over caps live
// in shared/aura.json; the browser reads the same file to show them, but only
// the server's reading decides anything.

import { readFileSync } from "node:fs";

export const AURA = JSON.parse(readFileSync(new URL("../shared/aura.json", import.meta.url), "utf8"));
export const PRICES = new Map(Object.entries(AURA.prices));

// either enough days, or enough time spent, earns a rung
export function titleFor(days, minutes) {
  const ladder = AURA.ladder;
  return (ladder.find((t) => days >= t.days || minutes >= t.minutes) ?? ladder[ladder.length - 1]).id;
}

const whole = (v, max) => (Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0);

// what a browser's local progress turns into, the one time an account takes
// it. nothing in it is trusted: the value is capped, specials come across
// cheapest first while they fit, and what's left of the cap is balance.
export function planClaim(local, caps = AURA.carry, prices = PRICES) {
  const wanted = Array.isArray(local?.owned) ? [...new Set(local.owned.filter((id) => typeof id === "string" && prices.has(id)))] : [];
  wanted.sort((a, b) => prices.get(a) - prices.get(b) || (a < b ? -1 : 1));
  const balance = whole(local?.balance, 1e9);
  const worth = Math.min(caps.aura, balance + wanted.reduce((s, id) => s + prices.get(id), 0));
  let room = worth;
  const owned = [];
  for (const id of wanted) {
    const p = prices.get(id);
    if (p > room) continue;
    owned.push(id);
    room -= p;
  }
  return {
    owned,
    aura: room,
    days: whole(local?.days, caps.days),
    minutes: whole(local?.minutes, caps.minutes),
  };
}

export const utcDay = (now) => new Date(now).toISOString().slice(0, 10);
