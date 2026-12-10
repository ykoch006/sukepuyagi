import test from "node:test";
import assert from "node:assert/strict";
import { act, age, cleanPet, FLOOR, hatch, mood } from "../src/laptop/apps/pet/petdata.ts";
import { createShell, words } from "../src/laptop/apps/terminal/shell.ts";

const H = 3_600_000;

test("pet: needs drift down slowly but never below the floor, and never die", () => {
  const p = hatch("  bean ", "cat", 0);
  assert.equal(p.name, "bean");
  const later = age(p, 3 * H);
  assert.ok(later.fed < p.fed && later.fed >= FLOOR);
  // a year away: asleep, rested, at worst peckish
  const year = age(p, 365 * 24 * H);
  assert.equal(year.rest, 100);
  assert.ok(year.fed >= FLOOR && year.play >= FLOOR);
  assert.notEqual(mood(year), undefined);
  // even after hours without the long-sleep rule, nothing drops under the floor
  let q = p;
  for (let i = 1; i <= 6; i++) q = age(q, i * H);
  assert.ok(Math.min(q.fed, q.play, q.rest) >= FLOOR);
});

test("pet: a click or two always makes it happy again", () => {
  let p = { ...hatch("x", "blob", 0), fed: FLOOR, play: FLOOR, rest: FLOOR };
  assert.notEqual(mood(p), "happy");
  for (const a of ["feed", "feed", "play", "play", "nap", "pat"]) p = act(p, a, 0);
  assert.ok(["happy", "content"].includes(mood(p)));
  assert.equal(cleanPet({ kind: "dragon" }), null);
  assert.equal(cleanPet({ kind: "bird", fed: -50, name: 7 }).fed, FLOOR);
  assert.equal(cleanPet({ kind: "bird", name: "\u0000" }).name, "mochi");
});

const env = (opened = []) => ({
  apps: [
    { id: "notes", title: "notes" },
    { id: "chess", title: "chess" },
    { id: "tasks", title: "tasks" },
  ],
  folders: [{ name: "games", items: ["chess"] }],
  open: (id) => opened.push(id),
  theme: (n) => (n ? `theme: ${n}` : ["paper", "night"]),
  now: () => new Date(2026, 11, 10, 12),
});

test("terminal: words, folders, open, and nothing runs", () => {
  assert.deepEqual(words(`echo "two words" 'and more' x`), ["echo", "two words", "and more", "x"]);
  const opened = [];
  const sh = createShell(env(opened));
  assert.equal(sh.run("ls").text, "games/  notes  tasks");
  assert.equal(sh.run("cd games").text, "");
  assert.equal(sh.cwd, "/games");
  assert.equal(sh.run("ls").text, "chess");
  sh.run("cd ..");
  assert.equal(sh.cwd, "/");
  assert.match(sh.run("cd /etc").text, /no such folder/);
  assert.equal(sh.run("open notes").text, "opening notes…");
  assert.deepEqual(opened, ["notes"]);
  assert.match(sh.run("rm -rf /").text, /nothing here can be deleted/);
  assert.match(sh.run("constructor").text, /not a command/);
  assert.match(sh.run("__proto__").text, /not a command/);
  assert.match(sh.run("$(whoami)").text, /not a command/);
  assert.equal(sh.run("clear").clear, true);
  assert.deepEqual(sh.complete("op"), ["open"]);
  assert.deepEqual(sh.complete("open n"), ["notes"]);
  assert.match(sh.run("cal").text, /December 2026/);
});
