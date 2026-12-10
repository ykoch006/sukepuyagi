// the laptop's windows: each app gets a frame with a title bar (minimise,
// maximise, close), and can be dragged by it, resized from the corner, and
// brought forward with a click. where each one was, which are open, and which
// is in front are kept, so the desktop comes back as you left it.
//
// closed windows stay in the page but hidden, so an app keeps its state (a
// tavli game, a half-typed search) and costs nothing while it's away.

import { cascade, drop, front, nextUp, raise, toFrac, toPx, validFrac, type Frac } from "./geometry";
import { icon } from "./icons";
import type { Stored } from "./store";
import type { Sfx } from "./sounds";

export type AppDef = {
  id: string;
  title: string;
  // default size, as a share of the desktop
  size: { w: number; h: number };
  // smallest it can be made, in pixels
  min: { w: number; h: number };
  // the app's insides: an element already in the page, or made the first
  // time it opens (and imported then, so it costs nothing until it's used)
  body?: HTMLElement;
  mount?: (body: HTMLElement) => void | Promise<void>;
  // it was shown, or changed size (canvases repaint)
  onShow?: () => void;
  // on the desktop as an icon (settings is reached from the menu too)
  desktop?: boolean;
};

export type WinState = { rect: Frac; min: boolean; max: boolean };
export type DeskState = {
  // every window that's open, back to front
  order: string[];
  // where each window was, open or not
  wins: Record<string, WinState>;
  opened: number;
};

// known: the apps' ids. a folder's window (folder:…) is kept too; if the folder's
// gone by the time the laptop opens, its window is dropped then
const knownId = (known: string[], id: string) => known.includes(id) || /^folder:[a-z0-9-]{6,40}$/.test(id);
export function cleanDesk(raw: Record<string, unknown>, known: string[]): Partial<DeskState> {
  const wins: Record<string, WinState> = {};
  if (raw.wins && typeof raw.wins === "object")
    for (const [id, w] of Object.entries(raw.wins as Record<string, any>)) {
      const rect = validFrac(w?.rect);
      if (knownId(known, id) && rect) wins[id] = { rect, min: w.min === true, max: w.max === true };
    }
  const order = Array.isArray(raw.order) ? [...new Set(raw.order.filter((id): id is string => typeof id === "string" && knownId(known, id) && !!wins[id]))] : [];
  return { wins, order, opened: typeof raw.opened === "number" ? raw.opened : 0 };
}

type Options = {
  desk: HTMLElement;
  apps: AppDef[];
  state: Stored<DeskState>;
  sfx: (s: Sfx) => void;
  // phones: every window fills the desktop
  narrow: () => boolean;
  // something moved (the video screen follows the music window)
  onLayout: () => void;
  // which windows are open, or which is in front, changed (the taskbar)
  onChange: () => void;
};

export function createWindows({ desk, apps, state, sfx, narrow, onLayout, onChange }: Options) {
  const defs = new Map(apps.map((a) => [a.id, a]));
  const frames = new Map<string, HTMLElement>();
  const mounted = new Set<string>();

  const st = () => state.value;
  const isOpen = (id: string) => st().order.includes(id);
  const isMin = (id: string) => !!st().wins[id]?.min;
  const showing = (id: string) => isOpen(id) && !isMin(id);
  const top = () => front(st().order, isMin);
  const size = () => ({ w: desk.clientWidth, h: desk.clientHeight });

  const setWin = (id: string, patch: Partial<WinState>) => {
    const was = st().wins[id];
    state.update({ wins: { ...st().wins, [id]: { ...was, ...patch } as WinState } });
  };

  // ── the frame ──
  const frame = (def: AppDef) => {
    let f = frames.get(def.id);
    if (f) return f;
    f = document.createElement("section");
    f.className = "win";
    f.dataset.app = def.id;
    f.setAttribute("role", "dialog");
    f.setAttribute("aria-label", def.title);
    f.hidden = true;
    const bar = document.createElement("header");
    bar.className = "winBar";
    const img = document.createElement("img");
    img.className = "winIcon";
    img.src = icon(def.id);
    img.alt = "";
    const title = document.createElement("span");
    title.className = "winTitle";
    title.textContent = def.title;
    const keys = document.createElement("span");
    keys.className = "winKeys";
    const key = (what: string, label: string, text: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.w = what;
      b.setAttribute("aria-label", label);
      b.title = label;
      b.textContent = text;
      keys.append(b);
    };
    key("min", "minimise", "_");
    key("max", "maximise", "□");
    key("close", "close", "×");
    bar.append(img, title, keys);
    const body = document.createElement("div");
    body.className = "winBody";
    const grip = document.createElement("i");
    grip.className = "winGrip";
    grip.setAttribute("aria-hidden", "true");
    f.append(bar, body, grip);
    desk.append(f);
    frames.set(def.id, f);

    keys.addEventListener("click", (e) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>("[data-w]")?.dataset.w;
      if (w === "min") minimise(def.id);
      else if (w === "max") toggleMax(def.id);
      else if (w === "close") close(def.id);
    });
    f.addEventListener("pointerdown", () => {
      if (top() !== def.id) focus(def.id);
    });
    bar.addEventListener("dblclick", (e) => {
      if (!(e.target as HTMLElement).closest("button")) toggleMax(def.id);
    });
    drag(def, f, bar, "move");
    drag(def, f, grip, "size");
    return f;
  };

  // dragging by the title bar (move) or the corner (size)
  const drag = (def: AppDef, f: HTMLElement, handle: HTMLElement, mode: "move" | "size") => {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button") || narrow() || st().wins[def.id]?.max) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const d = size();
      const start = toPx(st().wins[def.id].rect, d, def.min);
      const x0 = e.clientX;
      const y0 = e.clientY;
      let now = start;
      const move = (m: PointerEvent) => {
        const dx = m.clientX - x0;
        const dy = m.clientY - y0;
        // keep the title bar on the desktop, and the size within it
        now =
          mode === "move"
            ? { ...start, x: Math.min(d.w - start.w, Math.max(0, start.x + dx)), y: Math.min(d.h - 24, Math.max(0, start.y + dy)) }
            : { ...start, w: Math.min(d.w - start.x, Math.max(def.min.w, start.w + dx)), h: Math.min(d.h - start.y, Math.max(def.min.h, start.h + dy)) };
        Object.assign(f.style, { left: `${now.x}px`, top: `${now.y}px`, width: `${now.w}px`, height: `${now.h}px` });
        onLayout();
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        f.dataset.dragging = "false";
        // a window dragged partly off the bottom: keep where it was put
        const keep = { ...now, h: Math.min(now.h, d.h - now.y) };
        setWin(def.id, { rect: toFrac(keep, d) });
        place(def.id);
        if (mode === "size") def.onShow?.();
      };
      f.dataset.dragging = "true";
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  };

  // ── placing them ──
  const place = (id: string) => {
    const f = frames.get(id);
    const def = defs.get(id);
    const w = st().wins[id];
    if (!f || !def || !w) return;
    const order = st().order;
    f.hidden = !showing(id);
    f.style.zIndex = String(order.indexOf(id) + 1);
    f.dataset.front = String(top() === id);
    const full = w.max || narrow();
    f.dataset.max = String(full);
    if (full) Object.assign(f.style, { left: "0px", top: "0px", width: "100%", height: "100%" });
    else {
      const p = toPx(w.rect, size(), def.min);
      Object.assign(f.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` });
    }
  };
  const placeAll = () => {
    for (const id of frames.keys()) place(id);
    onLayout();
    onChange();
  };

  // ── open, close and the rest ──
  async function open(id: string) {
    const def = defs.get(id);
    if (!def) return;
    const f = frame(def);
    if (!st().wins[id]) setWin(id, { rect: cascade(def.size, st().opened), min: false, max: false });
    if (!isOpen(id)) {
      state.update({ opened: st().opened + 1 });
      sfx("open");
    }
    setWin(id, { min: false });
    state.update({ order: raise(st().order, id) });
    if (!mounted.has(id)) {
      mounted.add(id);
      const body = f.querySelector<HTMLElement>(".winBody")!;
      if (def.body) {
        def.body.hidden = false;
        body.append(def.body);
      }
      await def.mount?.(body);
    }
    placeAll();
    def.onShow?.();
  }
  function close(id: string) {
    if (!isOpen(id)) return;
    state.update({ order: drop(st().order, id) });
    sfx("close");
    placeAll();
  }
  function minimise(id: string) {
    if (!showing(id)) return;
    setWin(id, { min: true });
    sfx("min");
    placeAll();
  }
  function focus(id: string) {
    if (!isOpen(id)) return;
    setWin(id, { min: false });
    state.update({ order: raise(st().order, id) });
    placeAll();
    defs.get(id)?.onShow?.();
  }
  function toggleMax(id: string) {
    if (!isOpen(id)) return;
    setWin(id, { max: !st().wins[id].max });
    placeAll();
    defs.get(id)?.onShow?.();
  }

  // the desktop changed size: everything is placed again from its fractions
  let resizeAt = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeAt);
    resizeAt = requestAnimationFrame(() => {
      placeAll();
      const t = top();
      if (t) defs.get(t)?.onShow?.();
    });
  }).observe(desk);

  return {
    open,
    close,
    minimise,
    focus,
    toggleMax,
    isOpen,
    showing,
    top,
    // open windows, back to front
    get order() {
      return [...st().order];
    },
    // bring the window at the back forward (alt+.)
    cycle() {
      const id = nextUp(st().order, isMin);
      if (id) focus(id);
    },
    // the laptop opened: put back the windows that were open, as they were
    async restore() {
      // windows of things that are gone (a deleted folder) aren't reopened
      const gone = st().order.filter((id) => !defs.has(id));
      if (gone.length) state.update({ order: st().order.filter((id) => defs.has(id)) });
      for (const id of st().order) {
        const def = defs.get(id);
        if (!def) continue;
        const f = frame(def);
        // open by default but never placed yet: give it a spot
        if (!st().wins[id]) setWin(id, { rect: cascade(def.size, st().opened), min: false, max: false });
        if (!mounted.has(id)) {
          mounted.add(id);
          const body = f.querySelector<HTMLElement>(".winBody")!;
          if (def.body) {
            def.body.hidden = false;
            body.append(def.body);
          }
          await def.mount?.(body);
        }
      }
      placeAll();
      const t = top();
      if (t) defs.get(t)?.onShow?.();
    },
    // the slot to put the youtube screen in, when music is in front
    frame: (id: string) => frames.get(id) ?? null,
    placeAll,
    // a window made after the start (a folder's), or one changing its title
    add(def: AppDef) {
      defs.set(def.id, def);
      const f = frames.get(def.id);
      if (f) {
        f.querySelector(".winTitle")!.textContent = def.title;
        f.setAttribute("aria-label", def.title);
      }
    },
    // a window that can't come back (its folder was deleted)
    remove(id: string) {
      close(id);
      frames.get(id)?.remove();
      frames.delete(id);
      mounted.delete(id);
      defs.delete(id);
    },
    title: (id: string) => defs.get(id)?.title ?? id,
  };
}
