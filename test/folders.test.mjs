import test from "node:test";
import assert from "node:assert/strict";
import { addFolder, cleanFolders, folderOf, freshName, loose, MAX_FOLDERS, moveApp, removeFolder, renameFolder } from "../src/laptop/os/folders.ts";

const APPS = ["music", "timer", "notes", "tasks", "settings"];

test("folders: make, name, rename, delete", () => {
  let d = { folders: [] };
  d = addFolder(d, "folder-aa1");
  d = addFolder(d, "folder-aa2");
  assert.deepEqual(d.folders.map((f) => f.name), ["new folder", "new folder 2"]);
  assert.equal(freshName(d), "new folder 3");
  d = renameFolder(d, "folder-aa1", "  work   stuff ");
  assert.equal(d.folders[0].name, "work stuff");
  // an empty name leaves it as it was
  assert.equal(renameFolder(d, "folder-aa1", "   ").folders[0].name, "work stuff");
  assert.equal(renameFolder(d, "folder-aa1", "x".repeat(80)).folders[0].name.length, 32);
  // the same id twice, or a bad one, changes nothing
  assert.equal(addFolder(d, "folder-aa1").folders.length, 2);
  assert.equal(addFolder(d, "../x").folders.length, 2);
  d = removeFolder(d, "folder-aa2");
  assert.deepEqual(d.folders.map((f) => f.id), ["folder-aa1"]);
});

test("folders: an app is in one place at a time", () => {
  let d = addFolder(addFolder({ folders: [] }, "folder-aa1"), "folder-aa2");
  d = moveApp(d, "notes", "folder-aa1");
  d = moveApp(d, "tasks", "folder-aa1");
  assert.equal(folderOf(d, "notes"), "folder-aa1");
  assert.deepEqual(loose(d, APPS), ["music", "timer", "settings"]);
  d = moveApp(d, "notes", "folder-aa2");
  assert.deepEqual(d.folders.map((f) => f.items), [["tasks"], ["notes"]]);
  d = moveApp(d, "notes", null);
  assert.equal(folderOf(d, "notes"), null);
  // into a folder that doesn't exist: nothing moves
  assert.deepEqual(moveApp(d, "tasks", "nope-nope"), d);
  // deleting a folder puts its apps back on the desktop
  d = removeFolder(d, "folder-aa1");
  assert.deepEqual(loose(d, APPS), APPS);
});

test("folders: what's stored is checked", () => {
  const raw = {
    folders: [
      { id: "folder-aa1", name: "a", items: ["notes", "notes", "evil", 3] },
      { id: "folder-aa1", name: "dup", items: [] },
      { id: "BAD", name: "b", items: [] },
      { id: "folder-aa2", name: "", items: ["notes", "tasks"] },
      null,
    ],
  };
  assert.deepEqual(cleanFolders(raw, APPS), {
    folders: [
      { id: "folder-aa1", name: "a", items: ["notes"] },
      { id: "folder-aa2", name: "folder", items: ["tasks"] },
    ],
  });
  assert.deepEqual(cleanFolders("junk", APPS), { folders: [] });
  let d = { folders: [] };
  for (let i = 0; i < MAX_FOLDERS + 3; i++) d = addFolder(d, `folder-${String(i).padStart(3, "0")}`);
  assert.equal(d.folders.length, MAX_FOLDERS);
});
