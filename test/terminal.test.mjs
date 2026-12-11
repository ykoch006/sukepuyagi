import test from "node:test";
import assert from "node:assert/strict";
import { createShell, words } from "../src/laptop/apps/terminal/shell.ts";

const env = (opened = []) => ({
  apps: [
    { id: "notes", title: "notes" },
    { id: "solitaire", title: "solitaire" },
    { id: "tasks", title: "tasks" },
  ],
  folders: [{ name: "games", items: ["solitaire"] }],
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
  assert.equal(sh.run("ls").text, "solitaire");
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
