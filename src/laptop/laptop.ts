// your laptop, up close: sit down, click it, and its screen flips up in front
// of you. a small desktop with four apps (music, timer, look, games) and a bar with
// the time. the music app's insides are wired up in main; this runs the rest.

import { STICKERS, type Sticker } from "../cafe/character";
import { ACCENTS, LIDS, WALLPAPERS, readPicture, saveKit, wallpaperCss, type Kit } from "./kit";
import { PHASE_NAME, Pomodoro, clock } from "./timer";

export type AppId = "music" | "timer" | "look" | "games";
const FLIP_MS = 650;

type Options = {
  root: HTMLElement;
  kit: Kit;
  timer: Pomodoro;
  // the kit changed (and was saved)
  onKit: (kit: Kit) => void;
  onOpen: (open: boolean) => void;
  // something moved that the video screen should follow
  onLayout: () => void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (cls: string, text: string, onClick: () => void) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
};

export function createLaptop({ root, kit, timer, onKit, onOpen, onLayout }: Options) {
  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const display = q<HTMLElement>(".display");
  let isOpen = false;
  let current: AppId | null = "music";
  let settling = 0;

  // ── look of the thing ──
  const paintKit = () => {
    display.style.background = wallpaperCss(kit.wallpaper);
    root.style.setProperty("--lid", kit.lid);
    root.style.setProperty("--accent", kit.accent);
  };
  const change = (patch: Partial<Kit>) => {
    const before = { ...kit };
    Object.assign(kit, patch);
    if (!saveKit(kit)) {
      Object.assign(kit, before);
      lookNote.textContent = "that picture is too big to keep. try a smaller one";
      return;
    }
    lookNote.textContent = "";
    paintKit();
    paintLook();
    onKit(kit);
  };

  // ── opening and closing ──
  const open = (on: boolean) => {
    if (on === isOpen) return;
    isOpen = on;
    root.dataset.open = String(on);
    root.setAttribute("aria-hidden", String(!on));
    // the screen is mid-flip for a moment: the video waits till it's settled
    root.dataset.settled = "false";
    clearTimeout(settling);
    settling = window.setTimeout(() => {
      root.dataset.settled = String(on);
      onLayout();
    }, FLIP_MS);
    onOpen(on);
    onLayout();
  };
  q<HTMLButtonElement>(".lapClose").addEventListener("click", () => open(false));

  // ── apps ──
  const show = (app: AppId | null) => {
    current = app;
    for (const a of root.querySelectorAll<HTMLElement>(".app")) a.hidden = a.dataset.app !== app;
    for (const b of root.querySelectorAll<HTMLButtonElement>(".dock button")) b.setAttribute("aria-pressed", String(b.dataset.app === app));
    onLayout();
  };
  for (const b of root.querySelectorAll<HTMLButtonElement>(".dock button")) b.addEventListener("click", () => show(current === b.dataset.app ? null : (b.dataset.app as AppId)));
  for (const b of root.querySelectorAll<HTMLButtonElement>(".appClose")) b.addEventListener("click", () => show(null));

  // ── the bar: time, and the timer when it's going ──
  const osClock = q<HTMLElement>(".osClock");
  const osTimer = q<HTMLElement>(".osTimer");
  const hud = document.querySelector<HTMLElement>(".pomoHud")!;
  const tick = () => {
    osClock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const going = timer.running;
    const label = `${PHASE_NAME[timer.phase]} ${clock(timer.left)}`;
    osTimer.textContent = going ? label : "";
    // out in the café too, while the laptop is shut
    hud.hidden = !going || isOpen;
    hud.textContent = label;
    if (current === "timer" && isOpen) paintTimer();
  };
  window.setInterval(tick, 500);

  // ── timer app ──
  const timerApp = q<HTMLElement>(".timerApp");
  const tPhase = el("p", "tPhase");
  const tTime = el("p", "tTime");
  const tRounds = el("p", "tRounds");
  const tStart = button("tMain", "start", () => {
    if (timer.running) timer.pause();
    else timer.start();
    paintTimer();
  });
  const tKeys = el("div", "tKeys");
  tKeys.append(
    tStart,
    button("", "reset", () => {
      timer.reset();
      paintTimer();
    }),
    button("", "skip", () => {
      timer.skip();
      paintTimer();
    }),
    button("", "start over", () => {
      timer.restart();
      paintTimer();
    }),
  );
  const tSet = el("div", "tSet");
  const number = (label: string, key: "focus" | "short" | "long" | "rounds", min: number, max: number) => {
    const l = el("label", "tField");
    const i = el("input");
    i.type = "number";
    i.min = String(min);
    i.max = String(max);
    i.value = String(timer.settings[key]);
    i.addEventListener("change", () => {
      const v = Math.round(Math.min(max, Math.max(min, Number(i.value) || min)));
      i.value = String(v);
      timer.set({ [key]: v });
      paintTimer();
    });
    l.append(el("span", "", label), i);
    return l;
  };
  const check = (label: string, key: "autoStart" | "chime") => {
    const l = el("label", "tCheck");
    const i = el("input");
    i.type = "checkbox";
    i.checked = timer.settings[key];
    i.addEventListener("change", () => timer.set({ [key]: i.checked }));
    l.append(i, el("span", "", label));
    return l;
  };
  tSet.append(
    number("focus, min", "focus", 1, 180),
    number("break, min", "short", 1, 60),
    number("long break, min", "long", 1, 90),
    number("rounds before a long break", "rounds", 1, 12),
    check("start the next one by itself", "autoStart"),
    check("chime when time's up", "chime"),
  );
  const tFace = el("div", "tFace");
  tFace.append(tPhase, tTime, tRounds, tKeys);
  timerApp.append(tFace, tSet);
  function paintTimer() {
    tPhase.textContent = PHASE_NAME[timer.phase];
    tTime.textContent = clock(timer.left);
    tStart.textContent = timer.running ? "pause" : timer.left < timer.total - 1 ? "resume" : "start";
    const n = timer.settings.rounds;
    tRounds.textContent = Array.from({ length: n }, (_, i) => (i < timer.round - (timer.phase === "focus" ? 1 : 0) ? "●" : "○")).join(" ");
    timerApp.dataset.phase = timer.phase;
  }

  // ── look app ──
  const lookApp = q<HTMLElement>(".lookApp");
  const lookNote = el("p", "lookNote");
  const swatches = el("div", "swatches walls");
  for (const w of WALLPAPERS) {
    const b = button("wall", "", () => change({ wallpaper: { kind: "preset", id: w.id } }));
    b.dataset.id = w.id;
    b.title = w.name;
    b.setAttribute("aria-label", `${w.name} wallpaper`);
    b.style.background = w.css;
    swatches.append(b);
  }
  const wallColor = el("input");
  wallColor.type = "color";
  wallColor.setAttribute("aria-label", "wallpaper colour");
  wallColor.addEventListener("input", () => change({ wallpaper: { kind: "color", color: wallColor.value } }));
  const pic = el("input");
  pic.type = "file";
  pic.accept = "image/*";
  pic.hidden = true;
  pic.addEventListener("change", async () => {
    const f = pic.files?.[0];
    pic.value = "";
    if (!f) return;
    try {
      change({ wallpaper: { kind: "image", src: await readPicture(f) } });
    } catch {
      lookNote.textContent = "that file isn't a picture";
    }
  });
  const own = el("div", "lookRow");
  own.append(el("span", "", "or a colour"), wallColor, button("picPick", "use a picture…", () => pic.click()), pic);

  const lids = el("div", "swatches lids");
  for (const c of LIDS) {
    const b = button("dot", "", () => change({ lid: c }));
    b.dataset.color = c;
    b.style.background = c;
    b.setAttribute("aria-label", `lid ${c}`);
    lids.append(b);
  }
  const lidColor = el("input");
  lidColor.type = "color";
  lidColor.setAttribute("aria-label", "lid colour");
  lidColor.addEventListener("input", () => change({ lid: lidColor.value }));
  lids.append(lidColor);

  const stickerRow = el("div", "words");
  for (const s of STICKERS) {
    const b = button("word", s, () => change({ sticker: s as Sticker }));
    b.dataset.sticker = s;
    stickerRow.append(b);
  }
  const accents = el("div", "swatches");
  for (const c of ACCENTS) {
    const b = button("dot", "", () => change({ accent: c }));
    b.dataset.color = c;
    b.style.background = c;
    b.setAttribute("aria-label", `highlight ${c}`);
    accents.append(b);
  }
  const section = (title: string, ...kids: HTMLElement[]) => {
    const s = el("div", "lookSection");
    s.append(el("h3", "", title), ...kids);
    return s;
  };
  lookApp.append(
    section("wallpaper", swatches, own),
    section("lid", lids),
    section("sticker on the lid", stickerRow),
    section("highlight", accents),
    el("p", "lookAside", "the lid and sticker show on your laptop in the café. a picture stays on this computer."),
    lookNote,
  );
  function paintLook() {
    const w = kit.wallpaper;
    for (const b of swatches.querySelectorAll<HTMLElement>(".wall")) b.setAttribute("aria-pressed", String(w.kind === "preset" && w.id === b.dataset.id));
    if (w.kind === "color") wallColor.value = w.color;
    for (const b of lids.querySelectorAll<HTMLElement>(".dot")) b.setAttribute("aria-pressed", String(b.dataset.color === kit.lid));
    lidColor.value = kit.lid;
    for (const b of stickerRow.querySelectorAll<HTMLElement>(".word")) b.setAttribute("aria-pressed", String(b.dataset.sticker === kit.sticker));
    for (const b of accents.querySelectorAll<HTMLElement>(".dot")) b.setAttribute("aria-pressed", String(b.dataset.color === kit.accent));
  }

  paintKit();
  paintLook();
  paintTimer();
  show(current);
  tick();

  return {
    open,
    show,
    get isOpen() {
      return isOpen;
    },
    get app() {
      return current;
    },
    // where the video should sit: in the music app, or in the desktop's corner
    slot(): DOMRect | null {
      if (!isOpen || root.dataset.settled !== "true") return null;
      return q<HTMLElement>(current === "music" ? ".ytSlot" : ".ytCorner").getBoundingClientRect();
    },
  };
}
