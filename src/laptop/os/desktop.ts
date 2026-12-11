// the desktop's icons and folders. apps sit on the desktop or in a folder;
// folders open in their own windows. move an app by dragging it onto a folder
// (or into a folder's window, or back onto the desktop), or with the menu on
// a right-click (or the menu key, or shift+f10), which also makes, renames and
// deletes folders. f2 renames and delete deletes a selected folder.

import { addFolder, cleanFolders, folderOf, loose, moveApp, removeFolder, renameFolder, type Folders } from "./folders";
import { icon } from "./icons";
import { newId, type Vault } from "./vault";
import type { AppDef } from "./windows";

type Wins = {
  open(id: string): void;
  add(def: AppDef): void;
  remove(id: string): void;
  isOpen(id: string): boolean;
};

type Options = {
  desktop: HTMLElement;
  list: HTMLElement;
  apps: { id: string; title: string }[];
  vault: Vault;
  wins: Wins;
  // a tap opens (phones), a click only selects (mice)
  coarse: () => boolean;
};

const ITEM = "desktop-folders";
// a fresh desktop keeps the less-used apps in three folders. only shown, not
// saved: it's written once you change something, so it never overwrites the
// folders an account already has
const STARTER: Folders = {
  folders: [
    { id: "starter-cafe", name: "café", items: ["mail", "guestbook", "noticeboard"] },
    { id: "starter-games", name: "games", items: ["games", "solitaire", "minesweeper"] },
    { id: "starter-system", name: "system", items: ["look", "stats", "terminal"] },
  ],
};
const DRAG_SLOP = 6;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export function createDesktop({ desktop, list, apps, vault, wins, coarse }: Options) {
  const appIds = apps.map((a) => a.id);
  const title = (id: string) => apps.find((a) => a.id === id)?.title ?? id;
  const store = vault.collection<Folders>("pref", (r) => cleanFolders(r, appIds));
  const starter = cleanFolders(STARTER, appIds);
  const data = (): Folders => store.get(ITEM) ?? starter;
  const save = (d: Folders) => store.put({ folders: d.folders }, ITEM);
  const winId = (fid: string) => `folder:${fid}`;
  // folder windows that are showing a folder right now (re-drawn on changes)
  const views = new Map<string, HTMLElement>();
  let menuEl: HTMLElement | null = null;
  let renaming: string | null = null;
  // a drag just ended: the click that follows isn't a click
  let dragged = false;

  // ── icons ──
  const appIcon = (id: string) => {
    const b = el("button", "deskIcon");
    b.type = "button";
    b.dataset.app = id;
    const img = el("img");
    img.src = icon(id);
    img.alt = "";
    b.append(img, el("span", "", title(id)));
    b.addEventListener("click", () => {
      if (dragged) return;
      select(b);
      if (coarse()) wins.open(id);
    });
    b.addEventListener("dblclick", () => wins.open(id));
    b.addEventListener("keydown", (e) => {
      if (e.key === "Enter") wins.open(id);
    });
    draggable(b, id);
    return b;
  };
  const folderIcon = (fid: string, name: string) => {
    const b = el("button", "deskIcon");
    b.type = "button";
    b.dataset.folder = fid;
    const img = el("img");
    img.src = icon("folder");
    img.alt = "";
    b.append(img);
    if (renaming === fid) {
      const input = el("input", "deskRename");
      input.value = name;
      input.maxLength = 32;
      input.setAttribute("aria-label", "folder name");
      let done = false;
      const finish = (keep: boolean) => {
        if (done) return;
        done = true;
        renaming = null;
        if (keep) save(renameFolder(data(), fid, input.value));
        paint();
        list.querySelector<HTMLElement>(`[data-folder="${fid}"]`)?.focus();
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      });
      input.addEventListener("blur", () => finish(true));
      input.addEventListener("click", (e) => e.stopPropagation());
      b.append(input);
      window.setTimeout(() => {
        input.focus();
        input.select();
      });
    } else b.append(el("span", "", name));
    b.addEventListener("click", () => {
      select(b);
      if (coarse() && renaming !== fid) wins.open(winId(fid));
    });
    b.addEventListener("dblclick", () => wins.open(winId(fid)));
    b.addEventListener("keydown", (e) => {
      if (renaming === fid) return;
      if (e.key === "Enter") wins.open(winId(fid));
      else if (e.key === "F2") startRename(fid);
      else if (e.key === "Delete") deleteFolder(fid);
    });
    return b;
  };
  const select = (b: HTMLElement) => {
    for (const o of desktop.querySelectorAll(".deskIcon")) o.removeAttribute("aria-selected");
    b.setAttribute("aria-selected", "true");
  };

  // ── drawing ──
  function paint() {
    const d = data();
    list.replaceChildren(
      ...loose(d, appIds).map((id) => li(appIcon(id))),
      ...d.folders.map((f) => li(folderIcon(f.id, f.name))),
    );
    // each folder's window, named after it
    const live = new Set(d.folders.map((f) => winId(f.id)));
    for (const f of d.folders)
      wins.add({
        id: winId(f.id),
        title: f.name,
        size: { w: 0.46, h: 0.5 },
        min: { w: 220, h: 160 },
        mount: (body) => {
          body.classList.add("folderBody");
          views.set(f.id, body);
          paintFolder(f.id);
        },
      });
    for (const [fid, body] of views) {
      if (!live.has(winId(fid))) {
        views.delete(fid);
        wins.remove(winId(fid));
        void body;
      } else paintFolder(fid);
    }
  }
  const li = (b: HTMLElement) => {
    const l = el("li");
    l.append(b);
    return l;
  };
  function paintFolder(fid: string) {
    const body = views.get(fid);
    const f = data().folders.find((x) => x.id === fid);
    if (!body || !f) return;
    const ul = el("ul", "folderView");
    ul.dataset.folder = fid;
    ul.setAttribute("aria-label", f.name);
    ul.append(...f.items.map((id) => li(appIcon(id))));
    body.replaceChildren(ul);
    if (!f.items.length) body.append(el("p", "appEmpty", "empty. drag apps here, or right-click one on the desktop and pick this folder."));
  }

  // ── folders ──
  function newFolder() {
    const id = `folder-${newId().slice(0, 10)}`;
    const d = addFolder(data(), id);
    if (d === data()) return;
    renaming = id;
    save(d);
  }
  function startRename(fid: string) {
    renaming = fid;
    paint();
  }
  function deleteFolder(fid: string) {
    const f = data().folders.find((x) => x.id === fid);
    if (!f) return;
    // its apps come back to the desktop, so nothing is lost
    save(removeFolder(data(), fid));
  }

  // ── dragging ──
  function draggable(b: HTMLElement, app: string) {
    b.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let ghost: HTMLElement | null = null;
      let over: HTMLElement | null = null;
      const box = desktop.getBoundingClientRect();
      const target = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y) as HTMLElement | null;
        if (!hit || !desktop.contains(hit)) return null;
        return hit.closest<HTMLElement>(".deskIcon[data-folder], .folderBody") ?? (hit.closest(".win") ? null : desktop);
      };
      const move = (m: PointerEvent) => {
        if (!ghost) {
          if (Math.hypot(m.clientX - x0, m.clientY - y0) < DRAG_SLOP) return;
          ghost = el("div", "deskGhost");
          const img = el("img");
          img.src = icon(app);
          img.alt = "";
          ghost.append(img);
          desktop.append(ghost);
          b.dataset.dragging = "true";
        }
        ghost.style.left = `${m.clientX - box.left - 16}px`;
        ghost.style.top = `${m.clientY - box.top - 16}px`;
        const t = target(m.clientX, m.clientY);
        if (t !== over) {
          over?.removeAttribute("data-drop");
          over = t;
          if (over && over !== desktop) over.dataset.drop = "true";
        }
      };
      const up = (u: PointerEvent) => {
        b.removeEventListener("pointermove", move);
        b.removeEventListener("pointerup", up);
        b.removeEventListener("pointercancel", up);
        over?.removeAttribute("data-drop");
        if (!ghost) return;
        ghost.remove();
        b.dataset.dragging = "false";
        dragged = true;
        window.setTimeout(() => (dragged = false));
        if (u.type === "pointercancel") return;
        const t = target(u.clientX, u.clientY);
        if (!t) return;
        const to = t === desktop ? null : (t.dataset.folder ?? t.querySelector<HTMLElement>(".folderView")?.dataset.folder ?? null);
        if (to === folderOf(data(), app)) return;
        save(moveApp(data(), app, to));
      };
      // keep getting the pointer while it's dragged off the icon (a pointer
      // that can't be captured still drags, as long as it stays over it)
      try {
        b.setPointerCapture(e.pointerId);
      } catch {}
      b.addEventListener("pointermove", move);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
    });
  }

  // ── the right-click menu ──
  const closeMenu = () => {
    menuEl?.remove();
    menuEl = null;
  };
  function openMenu(x: number, y: number, items: [string, () => void][]) {
    closeMenu();
    const box = desktop.getBoundingClientRect();
    const m = el("ul", "ctxMenu");
    m.setAttribute("role", "menu");
    for (const [label, go] of items) {
      const l = el("li");
      const b = el("button", "menuItem", label);
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.addEventListener("click", () => {
        closeMenu();
        go();
      });
      l.append(b);
      m.append(l);
    }
    m.addEventListener("keydown", (e) => {
      const all = [...m.querySelectorAll<HTMLElement>("button")];
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMenu();
      } else if (e.key === "ArrowDown") all[(i + 1) % all.length].focus();
      else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length].focus();
      else return;
      e.preventDefault();
    });
    desktop.append(m);
    menuEl = m;
    m.style.left = `${Math.min(x - box.left, box.width - m.offsetWidth - 4)}px`;
    m.style.top = `${Math.min(y - box.top, box.height - m.offsetHeight - 4)}px`;
    m.querySelector<HTMLElement>("button")?.focus();
  }
  const menuFor = (target: HTMLElement | null): [string, () => void][] => {
    const icon = target?.closest<HTMLElement>(".deskIcon");
    const d = data();
    if (icon?.dataset.folder) {
      const fid = icon.dataset.folder;
      return [
        ["open", () => wins.open(winId(fid))],
        ["rename", () => startRename(fid)],
        ["delete (its apps come back here)", () => deleteFolder(fid)],
      ];
    }
    if (icon?.dataset.app) {
      const app = icon.dataset.app;
      const inside = folderOf(d, app);
      return [
        ["open", () => wins.open(app)],
        ...d.folders.filter((f) => f.id !== inside).map((f): [string, () => void] => [`put in “${f.name}”`, () => save(moveApp(data(), app, f.id))]),
        ...(inside ? [["back on the desktop", () => save(moveApp(data(), app, null))] as [string, () => void]] : []),
      ];
    }
    return [["new folder", newFolder]];
  };
  desktop.addEventListener("contextmenu", (e) => {
    const t = e.target as HTMLElement;
    // only the desktop and icons (folder windows included); apps keep their own
    if (t.closest(".win") && !t.closest(".folderBody")) return;
    if (t.closest(".ctxMenu, .taskbar")) return;
    e.preventDefault();
    const items = menuFor(t);
    if (t.closest(".folderBody") && !t.closest(".deskIcon")) return;
    openMenu(e.clientX, e.clientY, items);
  });
  // the keyboard way in: the menu key or shift+f10 on a selected icon
  desktop.addEventListener("keydown", (e) => {
    const icon = (e.target as HTMLElement).closest?.<HTMLElement>(".deskIcon");
    if (!icon || !(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) return;
    e.preventDefault();
    const r = icon.getBoundingClientRect();
    openMenu(r.left + r.width / 2, r.bottom, menuFor(icon));
  });
  desktop.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    if (menuEl && !t.closest(".ctxMenu")) closeMenu();
    if (t === desktop || t === list) for (const o of desktop.querySelectorAll(".deskIcon")) o.removeAttribute("aria-selected");
  });

  store.onChange(paint);
  paint();
  return { newFolder, paint };
}
