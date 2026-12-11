// the camcorder in your hands: equipping it raises the viewfinder and puts you
// in first person. stills and short tapes go to the album on your laptop
// (this browser only). everyone else sees you holding it; nobody else sees
// what you shoot.

import { addClip } from "./album";
import { cleanFx, createCompositor, crop43, FX_NAMES, MAX_SECONDS, record, timecode, toBlob, type Fx } from "./fx";

// what a place offers the camcorder
export type Lens = {
  // called right after each draw with the 3d canvas (null: stop)
  tap(fn: ((c: HTMLCanvasElement) => void) | null): void;
  zoom(k: number): void;
  canvas: HTMLCanvasElement;
};

const FX_KEY = "sukepuyagi.camcorder.fx";
const ZOOM_MAX = 12;
const DRAW_GAP = 1000 / 30 - 2;

export function createCamcorder(stage: HTMLElement, opts: { lens: () => Lens | null; where: () => string; held: (on: boolean) => void; note: (text: string) => void }) {
  let fx: Fx = (() => {
    try {
      return cleanFx(JSON.parse(localStorage.getItem(FX_KEY) ?? "null"));
    } catch {
      return cleanFx(null);
    }
  })();
  const root = document.createElement("div");
  root.className = "camcorder";
  root.hidden = true;
  root.innerHTML = `
    <div class="vfPic">
      <div class="vfHud" aria-hidden="true">
        <span class="vfMode">STBY</span>
        <span class="vfBatt"><i></i>60min</span>
        <span class="vfTape">SP <b>▸</b> 16BIT</span>
        <span class="vfZoom">W <span><i></i></span> T</span>
        <span class="vfTc">0:00:00:00</span>
        <span class="vfLeft"></span>
        <i class="vfCorner"></i><i class="vfCorner"></i><i class="vfCorner"></i><i class="vfCorner"></i>
        <div class="vfFlash"></div>
      </div>
    </div>
    <div class="vfControls">
      <button type="button" data-v="rec" class="vfRecBtn" aria-pressed="false" title="record (r)">rec</button>
      <button type="button" data-v="photo" title="photo (p)">photo</button>
      <button type="button" data-v="out" title="zoom out (-)">−</button>
      <button type="button" data-v="in" title="zoom in (+)">+</button>
      <button type="button" data-v="fx" aria-expanded="false">effects</button>
      <button type="button" data-v="away" title="put it away (c)">put away</button>
    </div>
    <div class="vfFx" hidden></div>`;
  stage.append(root);
  const pic = root.querySelector<HTMLElement>(".vfPic")!;
  const mode = root.querySelector<HTMLElement>(".vfMode")!;
  const tc = root.querySelector<HTMLElement>(".vfTc")!;
  const left = root.querySelector<HTMLElement>(".vfLeft")!;
  const zoomBar = root.querySelector<HTMLElement>(".vfZoom i")!;
  const flash = root.querySelector<HTMLElement>(".vfFlash")!;
  const recBtn = root.querySelector<HTMLButtonElement>('[data-v="rec"]')!;
  const fxBtn = root.querySelector<HTMLButtonElement>('[data-v="fx"]')!;
  const fxPanel = root.querySelector<HTMLElement>(".vfFx")!;
  const comp = createCompositor();
  comp.canvas.className = "vfCanvas";
  pic.prepend(comp.canvas);

  let on = false;
  let lens: Lens | null = null;
  let zoom = 1;
  let zoomWant = 1;
  let zoomHeld = 0;
  let drawnAt = 0;
  let rec: ReturnType<typeof record> = null;
  let saving = false;

  // the viewfinder sits exactly over the middle 4:3 of the 3d view, so
  // clicking through it still lands where you'd expect
  const fit = () => {
    const c = lens?.canvas;
    if (!c) return;
    const { sx, sy, sw, sh } = crop43(c.clientWidth || 1, c.clientHeight || 1);
    Object.assign(pic.style, { left: `${sx}px`, top: `${sy}px`, width: `${sw}px`, height: `${sh}px` });
  };
  const ro = new ResizeObserver(fit);

  const frame = (c: HTMLCanvasElement) => {
    const now = performance.now();
    // the zoom rocker: smooth in and out while it's held
    if (zoomHeld) zoomWant = Math.min(ZOOM_MAX, Math.max(1, zoomWant * Math.exp(zoomHeld * 0.03)));
    if (Math.abs(zoomWant - zoom) > 0.001) {
      zoom += (zoomWant - zoom) * 0.2;
      lens?.zoom(zoom);
      zoomBar.style.width = `${((zoom - 1) / (ZOOM_MAX - 1)) * 100}%`;
    }
    if (now - drawnAt < DRAW_GAP) return;
    drawnAt = now;
    comp.draw(c, fx, now);
    if (rec) {
      tc.textContent = timecode(rec.seconds);
      left.textContent = `${Math.max(0, Math.ceil(MAX_SECONDS - rec.seconds))}s left`;
    }
  };

  const paintFx = () => {
    fxPanel.replaceChildren(
      ...FX_NAMES.map(([k, label]) => {
        const l = document.createElement("label");
        const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: fx[k] as boolean });
        box.onchange = () => setFx({ ...fx, [k]: box.checked });
        l.append(box, ` ${label}`);
        return l;
      }),
    );
    const l = document.createElement("label");
    const range = Object.assign(document.createElement("input"), { type: "range", min: "0", max: "1", step: "0.05", value: String(fx.strength) });
    range.oninput = () => setFx({ ...fx, strength: Number(range.value) });
    l.append("strength ", range);
    fxPanel.append(l);
  };
  const setFx = (next: Fx) => {
    fx = cleanFx(next);
    try {
      localStorage.setItem(FX_KEY, JSON.stringify(fx));
    } catch {}
  };

  const shoot = async () => {
    if (!on || saving) return;
    flash.classList.remove("go");
    void flash.offsetWidth;
    flash.classList.add("go");
    try {
      const [photo, thumb] = await Promise.all([toBlob(comp.canvas, "image/jpeg", 0.92), comp.thumb()]);
      const created = Date.now();
      await addClip({ kind: "photo", name: `photo ${new Date(created).toLocaleString()}`, created, place: opts.where(), mime: "image/jpeg", duration: 0, thumb }, photo);
      opts.note("photo saved to the album on your laptop.");
    } catch {
      opts.note("couldn't save that photo.");
    }
  };

  const setRec = (going: boolean) => {
    recBtn.setAttribute("aria-pressed", String(going));
    recBtn.textContent = going ? "stop" : "rec";
    mode.textContent = going ? "● REC" : "STBY";
    root.classList.toggle("recording", going);
    if (!going) {
      tc.textContent = timecode(0);
      left.textContent = "";
    }
  };
  const startRec = async () => {
    if (!on || rec || saving) return;
    const thumb = comp.thumb();
    const where = opts.where();
    const created = Date.now();
    rec = record(
      comp.canvas,
      async (blob, mime, seconds) => {
        saving = true;
        try {
          await addClip({ kind: "video", name: `tape ${new Date(created).toLocaleString()}`, created, place: where, mime, duration: seconds, thumb: await thumb }, blob);
          opts.note(`saved ${Math.round(seconds)}s of tape to the album on your laptop.`);
        } catch {
          opts.note("couldn't save that recording.");
        }
        saving = false;
      },
      (why) => {
        opts.note(why);
        rec = null;
        setRec(false);
      },
    );
    if (rec) {
      setRec(true);
      // it stops by itself at the cap: catch that here too
      const r = rec;
      const watch = window.setInterval(() => {
        if (rec !== r) return clearInterval(watch);
        if (r.seconds >= MAX_SECONDS) stopRec();
      }, 250);
    }
  };
  const stopRec = () => {
    if (!rec) return;
    rec.stop();
    rec = null;
    setRec(false);
  };

  const zoomBy = (k: number) => (zoomWant = Math.min(ZOOM_MAX, Math.max(1, zoomWant * k)));
  root.addEventListener("click", (e) => {
    const v = (e.target as HTMLElement).closest<HTMLElement>("[data-v]")?.dataset.v;
    if (v === "rec") rec ? stopRec() : void startRec();
    else if (v === "photo") void shoot();
    else if (v === "fx") {
      fxPanel.hidden = !fxPanel.hidden;
      fxBtn.setAttribute("aria-expanded", String(!fxPanel.hidden));
      if (!fxPanel.hidden) paintFx();
    } else if (v === "away") set(false);
  });
  // hold + or − on screen to zoom
  for (const [v, dir] of [["in", 1], ["out", -1]] as const) {
    const b = root.querySelector<HTMLElement>(`[data-v="${v}"]`)!;
    b.addEventListener("pointerdown", () => (zoomHeld = dir));
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => (zoomHeld = 0));
  }
  // the wheel zooms the lens, not the room camera
  const wheel = (e: WheelEvent) => {
    if (!on || !(e.target as HTMLElement)?.closest?.("canvas, .vfPic")) return;
    e.preventDefault();
    e.stopPropagation();
    zoomBy(Math.exp(-e.deltaY * 0.0015));
  };
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable]");
  const key = (e: KeyboardEvent) => {
    if (!on || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "r") rec ? stopRec() : void startRec();
    else if (k === "p") void shoot();
    else if (k === "+" || k === "=") zoomHeld = 1;
    else if (k === "-" || k === "_") zoomHeld = -1;
    else if (k === "escape") set(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const keyUp = (e: KeyboardEvent) => ["+", "=", "-", "_"].includes(e.key) && (zoomHeld = 0);
  window.addEventListener("wheel", wheel, { capture: true, passive: false });
  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", keyUp);

  function set(next: boolean) {
    if (next === on) return;
    if (next) {
      lens = opts.lens();
      if (!lens) return;
      on = true;
      root.hidden = false;
      zoom = zoomWant = 1;
      zoomBar.style.width = "0%";
      setRec(false);
      ro.observe(lens.canvas);
      fit();
      lens.tap(frame);
    } else {
      stopRec();
      on = false;
      root.hidden = true;
      fxPanel.hidden = true;
      fxBtn.setAttribute("aria-expanded", "false");
      zoomHeld = 0;
      ro.disconnect();
      lens?.tap(null);
      lens?.zoom(1);
      lens = null;
    }
    opts.held(on);
  }

  return {
    set,
    get on() {
      return on;
    },
    get recording() {
      return !!rec;
    },
    // the place changed under it: let go of the old one
    dropped() {
      if (!on) return;
      stopRec();
      lens?.tap(null);
      lens = null;
      set(false);
    },
  };
}
