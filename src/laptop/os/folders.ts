// the desktop's folders: which apps sit in which folder. an app is in one
// folder at most; anything not in a folder is on the desktop itself. plain
// functions with no imports, so node can test them. kept with the laptop's
// other things (the vault), so they follow an account to other browsers.

export type Folder = { id: string; name: string; items: string[] };
export type Folders = { folders: Folder[] };

export const MAX_FOLDERS = 24;
export const NAME_MAX = 32;
const ID = /^[a-z0-9][a-z0-9-]{5,39}$/;

export const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : "");

// from storage: known apps only, each in one folder, no repeats
export function cleanFolders(raw: any, apps: string[]): Folders {
  const seen = new Set<string>();
  const ids = new Set<string>();
  const folders: Folder[] = [];
  for (const f of Array.isArray(raw?.folders) ? raw.folders : []) {
    if (!f || typeof f.id !== "string" || !ID.test(f.id) || ids.has(f.id) || folders.length >= MAX_FOLDERS) continue;
    ids.add(f.id);
    const items: string[] = [];
    for (const it of Array.isArray(f.items) ? f.items : [])
      if (typeof it === "string" && apps.includes(it) && !seen.has(it)) {
        seen.add(it);
        items.push(it);
      }
    folders.push({ id: f.id, name: cleanName(f.name) || "folder", items });
  }
  return { folders };
}

// a fresh name: "new folder", "new folder 2", …
export function freshName(d: Folders, base = "new folder") {
  const names = new Set(d.folders.map((f) => f.name));
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

export function addFolder(d: Folders, id: string, name = freshName(d)): Folders {
  if (d.folders.length >= MAX_FOLDERS || !ID.test(id) || d.folders.some((f) => f.id === id)) return d;
  return { folders: [...d.folders, { id, name: cleanName(name) || freshName(d), items: [] }] };
}

export const renameFolder = (d: Folders, id: string, name: string): Folders => {
  const n = cleanName(name);
  return n ? { folders: d.folders.map((f) => (f.id === id ? { ...f, name: n } : f)) } : d;
};

// a deleted folder's apps go back on the desktop
export const removeFolder = (d: Folders, id: string): Folders => ({ folders: d.folders.filter((f) => f.id !== id) });

// put an app in a folder, or on the desktop (null). it leaves wherever it was
export function moveApp(d: Folders, app: string, to: string | null): Folders {
  if (to !== null && !d.folders.some((f) => f.id === to)) return d;
  return {
    folders: d.folders.map((f) => {
      const items = f.items.filter((i) => i !== app);
      if (f.id === to) items.push(app);
      return { ...f, items };
    }),
  };
}

export const folderOf = (d: Folders, app: string) => d.folders.find((f) => f.items.includes(app))?.id ?? null;
// apps on the desktop itself, in the given order
export const loose = (d: Folders, apps: string[]) => apps.filter((a) => folderOf(d, a) === null);
