// the mural wall's painting screen. everyone at the café paints the same wall:
// strokes go out in small pieces as you paint, so others see it appear live,
// and come back from the server in the order everyone agrees on. reference
// pictures stay on your own computer, laid over the wall to trace or look at.

import * as THREE from "three";
import { BRUSHES, MURAL_H, MURAL_W, WALL, drawMuralStroke, onPictureReady, paintWall, type MuralStroke } from "./paint";

type Surface = { canvas: HTMLCanvasElement; texture: THREE.Texture };
type Options = {
  net: {
    readonly online: boolean;
    readonly id: number | null;
    paint: (st: Omit<MuralStroke, "by">) => void;
    paintPicture: (st: Omit<MuralStroke, "by"> & { img: string }) => void;
    unpaint: (g: number | null) => void;
  };
  surface: () => Surface | null;
  // whether you're by the tatami room (the button shows then)
  near: () => boolean;
  note: (text: string) => void;
  // painting now, with this colour on the brush (null: put the brush down)
  painting?: (colour: string | null) => void;
};
// the most a picture on the wall may weigh, as a data url (the server's limit too)
const PICTURE_MAX = 480_000;
type Shape = "free" | "line" | "rect" | "ellipse";
type Ref = { id: number; url: string; el: HTMLImageElement; thumb: HTMLButtonElement; x: number; y: number; w: number; ratio: number; opacity: number; shown: boolean };

const PALETTE = [
  "#1d1a17", "#4a4540", "#8c857a", "#d8d0c0", "#ffffff", "#e2d9c6",
  "#7a1f1f", "#c8402a", "#e8785a", "#f2b8a0", "#e85a8a", "#8a3a6a",
  "#c9862c", "#f0b43c", "#f4e27a", "#6a7a2a", "#3e7a40", "#8cc86a",
  "#1f5a6a", "#3a8ab0", "#a8d8f0", "#2a3a7a", "#5a4aa0", "#b8a0e0",
];
const BRUSH_LABEL: Record<string, string> = { pen: "pen", brush: "soft brush", marker: "marker", spray: "spray can", chalk: "chalk", nib: "ink nib", eraser: "eraser" };
const CHUNK = 290; // numbers per piece sent (the server takes up to 400, in a 2 KB message)
const FLUSH_MS = 90;

export function createMural(o: Options) {
  // ── the screen ──
  const root = document.createElement("div");
  root.className = "mural";
  root.dataset.open = "false";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "the mural wall");
  root.innerHTML = `
    <header class="mwHead">
      <span class="mwTitle">the mural wall</span>
      <span class="mwMode">
        <button type="button" data-mode="shared" title="the café's wall, painted by everyone">together</button>
        <button type="button" data-mode="private" title="a mural of your own, kept in this browser">just mine</button>
      </span>
      <label class="mwHang" hidden><input type="checkbox" /> show mine on the café wall (only you see it)</label>
      <span class="mwWho"></span>
      <span class="mwActs">
        <button type="button" data-act="undo" title="undo (ctrl z)">undo</button>
        <button type="button" data-act="redo" title="redo (ctrl shift z)">redo</button>
        <button type="button" data-act="fit" title="fit the wall (f)">fit</button>
        <button type="button" data-act="save" title="download the wall as a picture">save picture</button>
        <button type="button" data-act="load" title="lay a saved picture over the whole wall (undo takes it off)">load picture</button>
        <input type="file" class="mwLoad" accept="image/*" hidden />
        <button type="button" data-act="mine">clear mine</button>
        <button type="button" data-act="close" title="close (esc)">close</button>
      </span>
    </header>
    <nav class="mwTools" aria-label="tools">
      <small>brushes</small>
      ${BRUSHES.map((b, i) => `<button type="button" data-brush="${i}" title="${BRUSH_LABEL[b]} (${b === "eraser" ? "e" : i + 1})">${BRUSH_LABEL[b]}</button>`).join("")}
      <small>shape</small>
      <button type="button" data-shape="free" title="freehand (b)">freehand</button>
      <button type="button" data-shape="line" title="straight line (l), shift snaps">line</button>
      <button type="button" data-shape="rect" title="box (r), shift for square">box</button>
      <button type="button" data-shape="ellipse" title="oval (o), shift for circle">oval</button>
      <small>other</small>
      <button type="button" data-tool="pick" title="pick a colour off the wall (i)">eyedropper</button>
      <button type="button" data-tool="hand" title="move round the wall (h, or hold space)">move view</button>
    </nav>
    <div class="mwView">
      <div class="mwStage">
        <div class="mwRefs"></div>
        <canvas class="mwWet" width="${MURAL_W}" height="${MURAL_H}"></canvas>
        <div class="mwCursor"></div>
      </div>
      <p class="mwZoom"></p>
    </div>
    <aside class="mwSide">
      <section>
        <small>colour</small>
        <div class="mwColour"><input type="color" class="mwPicker" value="#c8402a" aria-label="colour" /><input type="text" class="mwHex" value="#c8402a" maxlength="7" spellcheck="false" aria-label="hex colour" /></div>
        <div class="mwPalette">${PALETTE.map((c) => `<button type="button" data-colour="${c}" style="background:${c}" title="${c}"></button>`).join("")}</div>
        <small>recent</small>
        <div class="mwRecent"></div>
      </section>
      <section>
        <label class="mwRange"><small>size</small><input type="range" class="mwSize" min="1" max="160" value="12" /><span class="mwSizeV">12</span></label>
        <label class="mwRange"><small>opacity</small><input type="range" class="mwAlpha" min="5" max="100" value="100" /><span class="mwAlphaV">100%</span></label>
        <label class="mwRange" title="smooths out shaky lines: the brush trails behind the pointer on a string"><small>stabilizer</small><input type="range" class="mwStab" min="0" max="10" value="0" /><span class="mwStabV">off</span></label>
        <canvas class="mwSample" width="240" height="56"></canvas>
      </section>
      <section class="mwRefSide">
        <small>reference pictures <em>· only you see these</em></small>
        <div class="mwRefAdd">
          <button type="button" data-ref="add">add picture</button>
          <input type="file" accept="image/*" multiple hidden />
        </div>
        <form class="mwRefUrl"><input type="url" placeholder="or paste a picture link…" aria-label="picture link" /></form>
        <p class="mwHint">or drop / paste a picture anywhere here</p>
        <div class="mwThumbs"></div>
        <div class="mwRefCtl" hidden>
          <label class="mwRange"><small>see-through</small><input type="range" class="mwRefOp" min="5" max="100" /></label>
          <label class="mwRange"><small>size</small><input type="range" class="mwRefSize" min="40" max="2400" /></label>
          <div class="mwRefBtns">
            <button type="button" data-ref="move" aria-pressed="false">move it</button>
            <button type="button" data-ref="show">hide</button>
            <button type="button" data-ref="front">fill wall</button>
            <button type="button" data-ref="remove">remove</button>
          </div>
        </div>
      </section>
      <p class="mwKeys">keys: 1–7 brushes · e eraser · i eyedropper · [ ] size · , . stabilizer · space drag to move · scroll to zoom · ctrl z undo</p>
    </aside>`;
  document.body.append(root);
  const $ = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const view = $<HTMLDivElement>(".mwView");
  const stage = $<HTMLDivElement>(".mwStage");
  const wet = $<HTMLCanvasElement>(".mwWet");
  const wg = wet.getContext("2d")!;
  const cursor = $<HTMLDivElement>(".mwCursor");
  const refsLayer = $<HTMLDivElement>(".mwRefs");
  const who = $<HTMLElement>(".mwWho");
  const zoomLabel = $<HTMLElement>(".mwZoom");

  // the wall itself: the café's surface if there is one (so painting shows in
  // the room), otherwise a canvas of our own
  const surface = o.surface();
  const wall = surface?.canvas ?? Object.assign(document.createElement("canvas"), { width: MURAL_W, height: MURAL_H });
  wall.classList.add("mwWall");
  const g = wall.getContext("2d", { willReadFrequently: true })!;
  // and your own private one, kept in this browser
  const own = Object.assign(document.createElement("canvas"), { width: MURAL_W, height: MURAL_H });
  own.classList.add("mwWall");
  own.hidden = true;
  const pg = own.getContext("2d", { willReadFrequently: true })!;
  stage.prepend(wall, own);
  let mode: "shared" | "private" = "shared";
  const ctx = () => (mode === "private" ? pg : g);
  let ownStrokes: MuralStroke[] = [];
  let hang = false;

  // ── the strokes: the agreed list, and yours still on their way ──
  let committed: MuralStroke[] = [];
  let pending: MuralStroke[] = [];
  const me = () => (o.net.online && o.net.id !== null ? o.net.id : -1);
  let nextG = 1;
  let nextK = 1;
  // per mural: your gestures (oldest first) and what undo took back
  type Group = Omit<MuralStroke, "by" | "g" | "k">[];
  const hist = { shared: { mine: [] as number[], redo: [] as Group[] }, private: { mine: [] as number[], redo: [] as Group[] } };
  const H = () => hist[mode];

  let uploadQueued = false;
  const upload = () => {
    if (!surface || uploadQueued) return;
    uploadQueued = true;
    requestAnimationFrame(() => {
      uploadQueued = false;
      surface.texture.needsUpdate = true;
    });
  };
  const redraw = () => {
    paintWall(g, committed);
    for (const st of pending) drawMuralStroke(g, st);
    upload();
  };
  const redrawOwn = () => {
    paintWall(pg, ownStrokes);
    if (hang) upload();
  };
  redraw();
  redrawOwn();
  onPictureReady(() => {
    redraw();
    redrawOwn();
  });
  // the room shows the shared wall, or (for you alone) yours
  const hangMine = (on: boolean) => {
    hang = on;
    if (surface) {
      surface.texture.image = on ? own : wall;
      upload();
    }
  };

  // ── keeping your own mural: in this browser's storage ──
  const db = (() => {
    let opened: Promise<IDBDatabase> | null = null;
    const open = () =>
      (opened ??= new Promise((ok, fail) => {
        const req = indexedDB.open("sukepuyagi", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      }));
    return {
      async get<T>(key: string): Promise<T | undefined> {
        const d = await open();
        return new Promise((ok, fail) => {
          const r = d.transaction("kv").objectStore("kv").get(key);
          r.onsuccess = () => ok(r.result as T | undefined);
          r.onerror = () => fail(r.error);
        });
      },
      async put(key: string, value: unknown) {
        const d = await open();
        return new Promise<void>((ok, fail) => {
          const t = d.transaction("kv", "readwrite");
          t.objectStore("kv").put(value, key);
          t.oncomplete = () => ok();
          t.onerror = () => fail(t.error);
        });
      },
    };
  })();
  let saveTimer = 0;
  const saveOwn = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => db.put("mural:mine", ownStrokes).catch(() => o.note("couldn't save your mural in this browser")), 500);
  };
  db.get<MuralStroke[]>("mural:mine")
    .then((list) => {
      if (Array.isArray(list)) {
        ownStrokes = list;
        redrawOwn();
      }
    })
    .catch(() => {});

  // ── brush settings ──
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem("mural") ?? "{}");
    } catch {
      return {};
    }
  })();
  let brush = Number.isInteger(saved.brush) ? saved.brush : 0;
  let colour: string = typeof saved.colour === "string" ? saved.colour : "#c8402a";
  let size: number = Number.isInteger(saved.size) ? saved.size : 12;
  let alpha: number = Number.isInteger(saved.alpha) ? saved.alpha : 100;
  let stab: number = Number.isInteger(saved.stab) ? saved.stab : 0;
  let recent: string[] = Array.isArray(saved.recent) ? saved.recent.slice(0, 8) : [];
  let shape: Shape = "free";
  let tool: "paint" | "pick" | "hand" = "paint";
  const save = () => localStorage.setItem("mural", JSON.stringify({ brush, colour, size, alpha, stab, recent, hang }));

  const picker = $<HTMLInputElement>(".mwPicker");
  const hex = $<HTMLInputElement>(".mwHex");
  const sizeIn = $<HTMLInputElement>(".mwSize");
  const alphaIn = $<HTMLInputElement>(".mwAlpha");
  const stabIn = $<HTMLInputElement>(".mwStab");
  const sample = $<HTMLCanvasElement>(".mwSample");
  const recentBox = $<HTMLDivElement>(".mwRecent");

  const paintSample = () => {
    const s = sample.getContext("2d")!;
    s.fillStyle = WALL;
    s.fillRect(0, 0, sample.width, sample.height);
    const p: number[] = [];
    for (let x = 16; x <= sample.width - 16; x += 4) p.push(x, Math.round(28 + Math.sin(x / 22) * 12));
    drawMuralStroke(s, { b: brush, c: colour, w: Math.min(size, 40), a: alpha, s: 7, p });
  };
  const syncUi = () => {
    root.querySelectorAll<HTMLButtonElement>("[data-brush]").forEach((b) => b.setAttribute("aria-pressed", String(tool === "paint" && Number(b.dataset.brush) === brush)));
    root.querySelectorAll<HTMLButtonElement>("[data-shape]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shape === shape)));
    root.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === tool)));
    root.querySelectorAll<HTMLButtonElement>("[data-colour]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.colour === colour)));
    picker.value = colour;
    if (document.activeElement !== hex) hex.value = colour;
    sizeIn.value = String(size);
    $<HTMLElement>(".mwSizeV").textContent = String(size);
    alphaIn.value = String(alpha);
    $<HTMLElement>(".mwAlphaV").textContent = `${alpha}%`;
    stabIn.value = String(stab);
    $<HTMLElement>(".mwStabV").textContent = stab ? String(stab) : "off";
    recentBox.innerHTML = recent.map((c) => `<button type="button" data-colour="${c}" style="background:${c}" title="${c}"></button>`).join("");
    paintSample();
    placeCursor();
    root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    $<HTMLLabelElement>(".mwHang").hidden = mode !== "private";
    if (Date.now() > clearArmed) $<HTMLButtonElement>('[data-act="mine"]').textContent = mode === "private" ? "start over" : "clear mine";
    sayWho();
    view.dataset.tool = panning ? "hand" : tool === "paint" ? (BRUSHES[brush] === "eraser" ? "erase" : "paint") : tool;
    save();
  };
  const setColour = (c: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(c)) return;
    colour = c.toLowerCase();
    if (BRUSHES[brush] === "eraser") brush = 0;
    if (isOpen()) o.painting?.(colour);
    syncUi();
  };
  const useColour = () => {
    // remember the colours actually painted with
    recent = [colour, ...recent.filter((c) => c !== colour)].slice(0, 8);
  };

  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b || !root.contains(b)) return;
    if (b.dataset.brush !== undefined) {
      brush = Number(b.dataset.brush);
      tool = "paint";
    } else if (b.dataset.shape) {
      shape = b.dataset.shape as Shape;
      tool = "paint";
    } else if (b.dataset.tool) tool = tool === b.dataset.tool ? "paint" : (b.dataset.tool as typeof tool);
    else if (b.dataset.colour) return setColour(b.dataset.colour);
    else if (b.dataset.mode) return setMode(b.dataset.mode === "private" ? "private" : "shared");
    else if (b.dataset.act) return act(b.dataset.act, b);
    else if (b.dataset.ref) return refAct(b.dataset.ref, b);
    else return;
    syncUi();
  });
  picker.addEventListener("input", () => setColour(picker.value));
  hex.addEventListener("input", () => {
    const v = hex.value.startsWith("#") ? hex.value : `#${hex.value}`;
    if (/^#[0-9a-f]{6}$/i.test(v)) setColour(v);
  });
  hex.addEventListener("blur", () => (hex.value = colour));
  sizeIn.addEventListener("input", () => {
    size = Number(sizeIn.value);
    syncUi();
  });
  stabIn.addEventListener("input", () => {
    stab = Number(stabIn.value);
    syncUi();
  });
  alphaIn.addEventListener("input", () => {
    alpha = Number(alphaIn.value);
    syncUi();
  });

  // ── the view: zoom and pan over the wall ──
  let z = 1;
  let tx = 0;
  let ty = 0;
  const applyView = () => {
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    stage.dataset.crisp = String(z >= 2);
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
    placeCursor();
  };
  const fit = () => {
    const r = view.getBoundingClientRect();
    z = Math.max(0.1, Math.min((r.width - 24) / MURAL_W, (r.height - 24) / MURAL_H));
    tx = (r.width - MURAL_W * z) / 2;
    ty = (r.height - MURAL_H * z) / 2;
    applyView();
  };
  const zoomAt = (px: number, py: number, factor: number) => {
    const nz = Math.max(0.15, Math.min(10, z * factor));
    const mx = (px - tx) / z;
    const my = (py - ty) / z;
    z = nz;
    tx = px - mx * z;
    ty = py - my * z;
    applyView();
  };
  view.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const r = view.getBoundingClientRect();
      // pinch on a trackpad comes as ctrl+wheel; plain scroll zooms too
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    },
    { passive: false },
  );
  // where on the wall a pointer is
  const wallAt = (e: { clientX: number; clientY: number }) => {
    const r = view.getBoundingClientRect();
    return { x: (e.clientX - r.left - tx) / z, y: (e.clientY - r.top - ty) / z };
  };

  // the brush outline under the pointer
  let pointerAt: { x: number; y: number } | null = null;
  function placeCursor() {
    const show = !!pointerAt && tool === "paint" && !panning && !(selected && moving);
    cursor.hidden = !show;
    if (!show || !pointerAt) return;
    const d = Math.max(2, size);
    cursor.style.width = cursor.style.height = `${d}px`;
    cursor.style.transform = `translate(${pointerAt.x - d / 2}px, ${pointerAt.y - d / 2}px)`;
    cursor.style.borderWidth = `${1 / z}px`;
  }

  // ── painting ──
  let space = false;
  let panning = false;
  let drag: { kind: "pan" | "paint" | "ref"; id: number; x: number; y: number; ox: number; oy: number } | null = null;
  let stroke: { g: number; s: number; pts: number[]; from: number; at: number; sent: boolean; sm: { x: number; y: number }; raw: { x: number; y: number }; start: { x: number; y: number }; end: { x: number; y: number } } | null = null;
  const live = () => alpha === 100 && BRUSHES[brush] !== "marker";

  const send = (pts: number[], gesture: number) => {
    if (pts.length < 2) return;
    const st = { g: gesture, k: nextK++, b: brush, c: colour, w: size, a: alpha, s: Math.floor(Math.random() * 2 ** 31), p: pts.map(Math.round) };
    if (mode === "private") {
      const full: MuralStroke = { ...st, by: -1 };
      drawMuralStroke(pg, full);
      ownStrokes.push(full);
      saveOwn();
      if (hang) upload();
      return;
    }
    const full: MuralStroke = { ...st, by: me() };
    drawMuralStroke(g, full);
    upload();
    if (o.net.online) {
      pending.push(full);
      o.net.paint(st);
    } else committed.push(full);
  };
  // a picture over the whole wall, as one gesture you can undo
  const sendPicture = (img: string, p: number[], gesture: number) => {
    const st = { g: gesture, k: nextK++, b: 0, c: "#000000", w: 1, a: 100, s: 0, p, img };
    if (mode === "private") {
      ownStrokes.push({ ...st, by: -1 });
      redrawOwn();
      saveOwn();
      return;
    }
    const full: MuralStroke = { ...st, by: me() };
    if (o.net.online) {
      pending.push(full);
      o.net.paintPicture(st);
    } else committed.push(full);
    redraw();
  };
  // the wall as a png: the shared one or yours, whichever you're painting
  const savePicture = () => {
    (mode === "private" ? own : wall).toBlob((blob) => {
      if (!blob) return o.note("couldn't make the picture");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `sukepuyagi-mural-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  };
  // a picture file, fitted inside the wall on bare plaster, small enough to send
  const loadPicture = (file: File) => {
    const url = URL.createObjectURL(file);
    const pic = new Image();
    pic.onerror = () => {
      URL.revokeObjectURL(url);
      o.note("that file isn't a picture");
    };
    pic.onload = () => {
      URL.revokeObjectURL(url);
      const c = document.createElement("canvas");
      c.width = MURAL_W;
      c.height = MURAL_H;
      const cg = c.getContext("2d")!;
      cg.fillStyle = WALL;
      cg.fillRect(0, 0, MURAL_W, MURAL_H);
      const k = Math.min(MURAL_W / pic.naturalWidth, MURAL_H / pic.naturalHeight);
      const w = pic.naturalWidth * k;
      const h = pic.naturalHeight * k;
      cg.drawImage(pic, (MURAL_W - w) / 2, (MURAL_H - h) / 2, w, h);
      // a mural saved from here goes back losslessly if it fits; otherwise webp, a little softer each try
      let img = c.toDataURL("image/png");
      for (const q of [0.92, 0.85, 0.75, 0.6]) {
        if (img.length <= PICTURE_MAX) break;
        img = c.toDataURL("image/webp", q);
      }
      if (img.length > PICTURE_MAX) return o.note("that picture is too detailed to put on the wall");
      const gesture = nextG++;
      sendPicture(img, [0, 0, MURAL_W, MURAL_H], gesture);
      H().mine.push(gesture);
      H().redo.length = 0;
      o.note("picture laid on the wall · undo takes it off");
    };
    pic.src = url;
  };
  const shapePoints = (a: { x: number; y: number }, b: { x: number; y: number }, square: boolean): number[] => {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    if (shape === "line") {
      if (square) {
        // snap to the nearest 45°
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        dx = Math.cos(ang) * len;
        dy = Math.sin(ang) * len;
      }
      return [a.x, a.y, a.x + dx, a.y + dy];
    }
    if (square) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * m;
    }
    if (shape === "rect") return [a.x, a.y, a.x + dx, a.y, a.x + dx, a.y + dy, a.x, a.y + dy, a.x, a.y];
    const cx = a.x + dx / 2;
    const cy = a.y + dy / 2;
    const out: number[] = [];
    for (let i = 0; i <= 72; i++) {
      const t = (i / 72) * Math.PI * 2;
      out.push(cx + (Math.cos(t) * dx) / 2, cy + (Math.sin(t) * dy) / 2);
    }
    return out;
  };
  const showWet = () => {
    wg.clearRect(0, 0, MURAL_W, MURAL_H);
    if (!stroke) return;
    const p = shape === "free" ? stroke.pts.slice(stroke.from) : shapePoints(stroke.start, stroke.end, shiftHeld);
    if (p.length >= 2) drawMuralStroke(wg, { b: brush, c: colour, w: size, a: alpha, s: stroke.s, p });
    if (stab && shape === "free") {
      wg.save();
      wg.strokeStyle = "rgba(40, 40, 40, 0.45)";
      wg.lineWidth = 1 / z;
      wg.setLineDash([4 / z, 3 / z]);
      wg.beginPath();
      wg.moveTo(stroke.sm.x, stroke.sm.y);
      wg.lineTo(stroke.raw.x, stroke.raw.y);
      wg.stroke();
      wg.restore();
    }
  };
  // send what's been painted so far (keeping the last point to carry on from)
  const flush = (end: boolean) => {
    if (!stroke) return;
    const part = stroke.pts.slice(stroke.from);
    if (part.length >= (end ? 2 : 4)) {
      send(part, stroke.g);
      stroke.sent = true;
      stroke.from = stroke.pts.length - 2;
    }
    stroke.at = performance.now();
  };
  let shiftHeld = false;

  view.addEventListener("pointerdown", (e) => {
    if (drag) return;
    const p = wallAt(e);
    view.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || space || tool === "hand") {
      e.preventDefault();
      drag = { kind: "pan", id: e.pointerId, x: e.clientX, y: e.clientY, ox: tx, oy: ty };
      panning = true;
      syncUi();
      return;
    }
    if (e.button !== 0) return;
    if (selected && moving) {
      drag = { kind: "ref", id: e.pointerId, x: p.x, y: p.y, ox: selected.x, oy: selected.y };
      return;
    }
    if (tool === "pick") {
      const d = ctx().getImageData(Math.max(0, Math.min(MURAL_W - 1, Math.floor(p.x))), Math.max(0, Math.min(MURAL_H - 1, Math.floor(p.y))), 1, 1).data;
      setColour(`#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
      tool = "paint";
      syncUi();
      return;
    }
    drag = { kind: "paint", id: e.pointerId, x: p.x, y: p.y, ox: 0, oy: 0 };
    H().redo.length = 0;
    stroke = { g: nextG++, s: Math.floor(Math.random() * 2 ** 31), pts: [p.x, p.y], from: 0, at: performance.now(), sent: false, sm: { ...p }, raw: { ...p }, start: p, end: p };
    shiftHeld = e.shiftKey;
    showWet();
  });
  view.addEventListener("pointermove", (e) => {
    const p = wallAt(e);
    pointerAt = p;
    placeCursor();
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.kind === "pan") {
      tx = drag.ox + (e.clientX - drag.x);
      ty = drag.oy + (e.clientY - drag.y);
      applyView();
      return;
    }
    if (drag.kind === "ref" && selected) {
      selected.x = drag.ox + (p.x - drag.x);
      selected.y = drag.oy + (p.y - drag.y);
      placeRef(selected);
      return;
    }
    if (!stroke) return;
    shiftHeld = e.shiftKey;
    if (shape !== "free") {
      stroke.end = p;
      showWet();
      return;
    }
    // every sample the pointer gave, not just the last of the frame
    const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
    // the stabilizer: the brush follows the pointer on a weighted string, so
    // the shake in a hand-drawn line smooths out
    const follow = 1 / (1 + stab * stab * 0.6);
    for (const ev of events.length ? events : [e]) {
      const raw = wallAt(ev);
      stroke.raw = raw;
      stroke.sm.x += (raw.x - stroke.sm.x) * follow;
      stroke.sm.y += (raw.y - stroke.sm.y) * follow;
      const q = stab ? { ...stroke.sm } : raw;
      const lx = stroke.pts[stroke.pts.length - 2];
      const ly = stroke.pts[stroke.pts.length - 1];
      if (Math.hypot(q.x - lx, q.y - ly) < Math.max(1.2, size * 0.06)) continue;
      stroke.pts.push(q.x, q.y);
      if (stroke.pts.length - stroke.from >= CHUNK) flush(false);
    }
    // send as you go, so others see it appear (see-through paint waits for the
    // end, so its pieces don't overlap darker)
    if (live() && performance.now() - stroke.at > FLUSH_MS) flush(false);
    showWet();
  });
  const finish = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (d.kind === "pan") {
      panning = false;
      syncUi();
      return;
    }
    if (d.kind !== "paint" || !stroke) return;
    if (shape === "free") {
      // let go: the brush catches up with where the pointer ended
      if (stab) {
        const a = { ...stroke.sm };
        const b = stroke.raw;
        const n = Math.min(12, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3));
        for (let i = 1; i <= n; i++) {
          const t = 1 - Math.pow(1 - i / n, 2);
          stroke.pts.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
        }
      }
      flush(true);
    } else {
      const p = shapePoints(stroke.start, stroke.end, e.shiftKey);
      if (Math.hypot(stroke.end.x - stroke.start.x, stroke.end.y - stroke.start.y) > 1) {
        send(p, stroke.g);
        stroke.sent = true;
      }
    }
    if (stroke.sent) H().mine.push(stroke.g);
    stroke = null;
    useColour();
    showWet();
    syncUi();
  };
  view.addEventListener("pointerup", finish);
  view.addEventListener("pointercancel", finish);
  view.addEventListener("pointerleave", () => {
    pointerAt = null;
    placeCursor();
  });
  view.addEventListener("contextmenu", (e) => e.preventDefault());

  // ── undo, redo, clearing your own ──
  const takeMine = (gesture: number | null) => {
    if (mode === "private") {
      const hit = (st: MuralStroke) => gesture === null || st.g === gesture;
      const gone = ownStrokes.filter(hit);
      ownStrokes = ownStrokes.filter((st) => !hit(st));
      redrawOwn();
      saveOwn();
      return gone;
    }
    const id = me();
    const hit = (st: MuralStroke) => st.by === id && (gesture === null || st.g === gesture);
    const gone = [...committed.filter(hit), ...pending.filter(hit)];
    committed = committed.filter((st) => !hit(st));
    pending = pending.filter((st) => !hit(st));
    redraw();
    if (o.net.online) o.net.unpaint(gesture);
    return gone;
  };
  let clearArmed = 0;
  function act(what: string, btn: HTMLButtonElement) {
    if (what === "close") close();
    else if (what === "fit") fit();
    else if (what === "save") savePicture();
    else if (what === "load") loadInput.click();
    else if (what === "undo") undo();
    else if (what === "redo") redoOne();
    else if (what === "mine") {
      // asks once before taking back everything you painted
      if (Date.now() > clearArmed) {
        clearArmed = Date.now() + 3000;
        btn.textContent = "sure? click again";
        setTimeout(syncUi, 3000);
        return;
      }
      clearArmed = 0;
      takeMine(null);
      H().mine.length = 0;
      H().redo.length = 0;
      syncUi();
    }
  }
  const undo = () => {
    const gesture = H().mine.pop();
    if (gesture === undefined) return;
    const gone = takeMine(gesture);
    if (gone.length) H().redo.push(gone.map(({ by, g: _g, k, ...rest }) => rest));
  };
  const redoOne = () => {
    const group = H().redo.pop();
    if (!group) return;
    const gesture = nextG++;
    const keep = { brush, colour, size, alpha };
    for (const st of group) {
      if (st.img) {
        sendPicture(st.img, st.p, gesture);
        continue;
      }
      brush = st.b;
      colour = st.c;
      size = st.w;
      alpha = st.a;
      send(st.p, gesture);
    }
    ({ brush, colour, size, alpha } = keep);
    H().mine.push(gesture);
  };

  const loadInput = $<HTMLInputElement>(".mwLoad");
  loadInput.addEventListener("change", () => {
    const file = loadInput.files?.[0];
    loadInput.value = "";
    if (file) loadPicture(file);
  });

  // ── reference pictures ──
  const refs: Ref[] = [];
  let selected: Ref | null = null;
  let moving = false;
  let nextRef = 1;
  const fileIn = $<HTMLInputElement>('.mwRefAdd input[type="file"]');
  const thumbs = $<HTMLDivElement>(".mwThumbs");
  const refCtl = $<HTMLDivElement>(".mwRefCtl");
  const refOp = $<HTMLInputElement>(".mwRefOp");
  const refSize = $<HTMLInputElement>(".mwRefSize");
  const placeRef = (r: Ref) => {
    r.el.style.transform = `translate(${r.x}px, ${r.y}px)`;
    r.el.style.width = `${r.w}px`;
    r.el.style.opacity = String(r.opacity);
    r.el.hidden = !r.shown;
  };
  const syncRefs = () => {
    refCtl.hidden = !selected;
    for (const r of refs) r.thumb.setAttribute("aria-pressed", String(r === selected));
    if (!selected) {
      moving = false;
      return;
    }
    refOp.value = String(Math.round(selected.opacity * 100));
    refSize.value = String(Math.round(selected.w));
    $<HTMLButtonElement>('[data-ref="move"]').setAttribute("aria-pressed", String(moving));
    $<HTMLButtonElement>('[data-ref="show"]').textContent = selected.shown ? "hide" : "show";
    view.dataset.moving = String(moving);
    placeCursor();
  };
  const addRef = (url: string, revoke: boolean) => {
    const el = new Image();
    el.className = "mwRef";
    el.draggable = false;
    el.alt = "";
    el.onerror = () => {
      o.note("couldn't load that picture");
      removeRef(r);
    };
    el.onload = () => {
      r.ratio = el.naturalHeight / el.naturalWidth || 1;
      // start it in the top right corner, a third of the wall wide
      r.w = Math.min(MURAL_W * 0.34, (MURAL_H * 0.8) / r.ratio);
      r.x = MURAL_W - r.w - 16 - (refs.length - 1) * 24;
      r.y = 16 + (refs.length - 1) * 24;
      placeRef(r);
      syncRefs();
    };
    el.src = url;
    const thumb = document.createElement("button");
    thumb.type = "button";
    thumb.className = "mwThumb";
    thumb.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
    thumb.title = "reference picture";
    const r: Ref = { id: nextRef++, url: revoke ? url : "", el, thumb, x: 0, y: 0, w: 300, ratio: 1, opacity: 0.6, shown: true };
    thumb.addEventListener("click", () => {
      selected = selected === r ? null : r;
      moving = false;
      syncRefs();
    });
    refs.push(r);
    refsLayer.append(el);
    thumbs.append(thumb);
    selected = r;
    placeRef(r);
    syncRefs();
  };
  const removeRef = (r: Ref) => {
    const i = refs.indexOf(r);
    if (i < 0) return;
    refs.splice(i, 1);
    r.el.remove();
    r.thumb.remove();
    if (r.url) URL.revokeObjectURL(r.url);
    if (selected === r) selected = null;
    syncRefs();
  };
  const addFiles = (files: Iterable<File>) => {
    for (const f of files) if (f.type.startsWith("image/")) addRef(URL.createObjectURL(f), true);
  };
  function refAct(what: string, _b: HTMLButtonElement) {
    if (what === "add") return fileIn.click();
    if (!selected) return;
    if (what === "move") moving = !moving;
    else if (what === "show") selected.shown = !selected.shown;
    else if (what === "remove") return removeRef(selected);
    else if (what === "front") {
      // stretch it over the whole wall, for tracing
      selected.w = Math.min(MURAL_W, MURAL_H / selected.ratio);
      selected.x = (MURAL_W - selected.w) / 2;
      selected.y = (MURAL_H - selected.w * selected.ratio) / 2;
      selected.shown = true;
    }
    placeRef(selected);
    syncRefs();
  }
  fileIn.addEventListener("change", () => {
    if (fileIn.files) addFiles(fileIn.files);
    fileIn.value = "";
  });
  $<HTMLFormElement>(".mwRefUrl").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>(".mwRefUrl input");
    const url = input.value.trim();
    if (/^https?:\/\//i.test(url)) addRef(url, false);
    input.value = "";
  });
  refOp.addEventListener("input", () => {
    if (!selected) return;
    selected.opacity = Number(refOp.value) / 100;
    placeRef(selected);
  });
  refSize.addEventListener("input", () => {
    if (!selected) return;
    const cx = selected.x + selected.w / 2;
    const cy = selected.y + (selected.w * selected.ratio) / 2;
    selected.w = Number(refSize.value);
    selected.x = cx - selected.w / 2;
    selected.y = cy - (selected.w * selected.ratio) / 2;
    placeRef(selected);
  });
  root.addEventListener("dragover", (e) => {
    if (!isOpen()) return;
    e.preventDefault();
    root.dataset.drop = "true";
  });
  root.addEventListener("dragleave", (e) => {
    if (e.target === root || !root.contains(e.relatedTarget as Node)) root.dataset.drop = "false";
  });
  root.addEventListener("drop", (e) => {
    e.preventDefault();
    root.dataset.drop = "false";
    if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files);
    else {
      const url = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain");
      if (url && /^https?:\/\//i.test(url.trim())) addRef(url.trim(), false);
    }
  });
  window.addEventListener("paste", (e) => {
    if (!isOpen()) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });

  // ── keys, while the wall is open: these don't reach the café ──
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input[type=text], input[type=url], textarea");
  const keyDown = (e: KeyboardEvent) => {
    if (!isOpen()) return;
    if (e.key === "Escape") {
      e.stopImmediatePropagation();
      if (typing(e.target)) (e.target as HTMLElement).blur();
      else close();
      return;
    }
    if (typing(e.target)) return;
    e.stopImmediatePropagation();
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k === "z") {
      e.preventDefault();
      if (e.shiftKey) redoOne();
      else undo();
      return;
    }
    if (mod && k === "y") {
      e.preventDefault();
      redoOne();
      return;
    }
    if (mod) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (!space) {
        space = true;
        view.dataset.tool = "hand";
      }
      return;
    }
    if (/^[1-7]$/.test(k)) {
      brush = Number(k) - 1;
      tool = "paint";
    } else if (k === "e") {
      brush = BRUSHES.indexOf("eraser");
      tool = "paint";
    } else if (k === "i") tool = "pick";
    else if (k === "h") tool = tool === "hand" ? "paint" : "hand";
    else if (k === "b") shape = "free";
    else if (k === "l") shape = "line";
    else if (k === "r") shape = "rect";
    else if (k === "o") shape = "ellipse";
    else if (k === "f") return fit();
    else if (k === ",") stab = Math.max(0, stab - 1);
    else if (k === ".") stab = Math.min(10, stab + 1);
    else if (k === "[") size = Math.max(1, size - Math.max(1, Math.round(size * 0.15)));
    else if (k === "]") size = Math.min(160, size + Math.max(1, Math.round(size * 0.15)));
    else return;
    e.preventDefault();
    syncUi();
  };
  const keyUp = (e: KeyboardEvent) => {
    if (e.code === "Space" && space) {
      space = false;
      syncUi();
    }
  };
  window.addEventListener("keydown", keyDown, true);
  window.addEventListener("keyup", keyUp, true);

  // ── which mural you're painting ──
  const hangBox = $<HTMLInputElement>(".mwHang input");
  hangBox.addEventListener("change", () => {
    hangMine(hangBox.checked);
    save();
  });
  if (saved.hang === true) {
    hangBox.checked = true;
    hangMine(true);
  }
  function setMode(m: typeof mode) {
    if (stroke) return;
    mode = m;
    wall.hidden = m === "private";
    own.hidden = m === "shared";
    syncUi();
  }
  const sayWho = () => {
    who.textContent =
      mode === "private"
        ? "your own mural · nobody else sees it · it stays in this browser"
        : o.net.online
          ? "everyone here paints this together · your strokes show for others as you paint"
          : "you're offline: only you will see this";
  };

  // ── opening and closing ──
  const isOpen = () => root.dataset.open === "true";
  const button = document.querySelector<HTMLButtonElement>('[data-action="mural"]');
  const open = () => {
    root.dataset.open = "true";
    button?.setAttribute("aria-expanded", "true");
    o.painting?.(colour);
    requestAnimationFrame(fit);
    syncUi();
  };
  function close() {
    root.dataset.open = "false";
    button?.setAttribute("aria-expanded", "false");
    o.painting?.(null);
    drag = null;
    stroke = null;
    showWet();
  }
  button?.addEventListener("click", () => (isOpen() ? close() : open()));
  window.addEventListener("resize", () => isOpen() && fit());
  const timer = window.setInterval(() => {
    if (button) button.hidden = !o.near() && !isOpen();
  }, 300);
  syncUi();

  return {
    open,
    close,
    get isOpen() {
      return isOpen();
    },
    get colour() {
      return colour;
    },
    // everything on the wall, as the server has it (on arrival)
    setAll(strokes: MuralStroke[]) {
      committed = strokes;
      pending = [];
      hist.shared.mine.length = 0;
      hist.shared.redo.length = 0;
      redraw();
    },
    // a stroke from the server; yours come back to take their place in line
    add(st: MuralStroke) {
      if (st.by === me()) {
        const i = pending.findIndex((p) => p.k === st.k && p.g === st.g);
        if (i >= 0) {
          pending.splice(i, 1);
          committed.push(st);
          return;
        }
      }
      committed.push(st);
      drawMuralStroke(g, st);
      upload();
    },
    remove(by: number, gesture: number | null) {
      const before = committed.length;
      committed = committed.filter((st) => !(st.by === by && (gesture === null || st.g === gesture)));
      if (committed.length !== before) redraw();
    },
    trim(n: number) {
      committed.splice(0, n);
      redraw();
    },
    dispose() {
      clearInterval(timer);
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("keyup", keyUp, true);
      for (const r of [...refs]) removeRef(r);
      root.remove();
    },
  };
}
