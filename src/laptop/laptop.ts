// your laptop, up close: sit down, click it, and its screen flips up in front
// of you. a small desktop from around 2000: icons, windows you can drag,
// stack, minimise and maximise, a taskbar with a café menu and a clock, and
// themes. the music app's insides are wired up in main; the timer and look
// apps are here; the window manager and the rest are in ./os.

import { STICKERS, type Sticker } from "../cafe/character";
import { ACCENTS, LIDS, WALLPAPERS, readPicture, saveKit, wallpaperCss, type Kit } from "./kit";
import { PHASE_NAME, Pomodoro, clock } from "./timer";
import { cleanDesk, createWindows, type AppDef, type DeskState } from "./os/windows";
import { stored } from "./os/store";
import { icon } from "./os/icons";
import { applyTheme } from "./os/themes";
import { createSfx } from "./os/sounds";
import { createDesktop } from "./os/desktop";
import { reduceMotion, settings } from "./os/settings";
import { applyExtras, boot, createSaver, extrasUi, SAVERS, usable } from "./os/cosmetics";
import { PRICES, type Aura } from "../cafe/aura";
import type { SpecialId } from "../cafe/character";
import type { Vault } from "./os/vault";
import type { AppCtx } from "./apps/ui";

export type AppId = "music" | "timer" | "notes" | "tasks" | "journal" | "calendar" | "files" | "stats" | "calculator" | "solitaire" | "minesweeper" | "chess" | "reversi" | "pet" | "terminal" | "regulars" | "mail" | "guestbook" | "noticeboard" | "mixtapes" | "look" | "games" | "settings";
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
  // fullscreen laptop on or off
  onFull: (full: boolean) => void;
  // an app came to the front or changed size (canvases repaint)
  onShow: (app: AppId) => void;
  audio: () => AudioContext | null;
  // the laptop's private things (os/vault.ts)
  vault: Vault;
  // for settings › account
  openAccount: () => void;
  signedIn: () => boolean;
  // aura, for the look app's shop pieces
  aura: Aura;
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

export function createLaptop({ root, kit, timer, onKit, onOpen, onLayout, onFull, onShow, audio, vault, openAccount, signedIn, aura }: Options) {
  const owns = (item: string) => aura.owned.has(item as SpecialId);
  const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const display = q<HTMLElement>(".display");
  const desktop = q<HTMLElement>(".desktop");
  const body = (id: string) => q<HTMLElement>(`[data-body="${id}"]`);
  let isOpen = false;
  let full = false;
  let settling = 0;
  const narrow = matchMedia("(max-width: 720px)");
  const sfx = createSfx(audio, () => settings.value.sounds);

  // ── look of the thing ──
  const paintKit = () => {
    display.style.background = wallpaperCss(kit.wallpaper);
    root.style.setProperty("--lid", kit.lid);
    root.style.setProperty("--accent", kit.accent);
    applyExtras(root, display, kit.extras, owns);
  };
  const paintSettings = () => {
    const s = settings.value;
    applyTheme(root, s.theme);
    root.dataset.motion = reduceMotion(s) ? "less" : "full";
  };
  settings.onChange(paintSettings);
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

  // ── the apps and their windows ──
  // an app can be opened at one of its things (files → a note); the app takes
  // it once it's mounted
  const takers = new Map<string, (arg: string) => void>();
  const waiting = new Map<string, string>();
  const ctx: AppCtx = {
    vault,
    timer,
    apps: () => APPS.filter((a) => a.desktop).map((a) => ({ id: a.id, title: a.title })),
    open: async (id, arg) => {
      if (arg !== undefined) waiting.set(id, arg);
      await wins.open(id);
      const take = takers.get(id);
      const a = waiting.get(id);
      if (take && a !== undefined) {
        waiting.delete(id);
        take(a);
      }
    },
  };
  type Mount = (b: HTMLElement, c: AppCtx) => void | { take?: (arg: string) => void };
  function lazy(id: AppId, title: string, size: AppDef["size"], min: AppDef["min"], load: () => Promise<Mount>): AppDef {
    return {
      id,
      title,
      size,
      min,
      desktop: true,
      mount: async (b) => {
        b.append(el("p", "appEmpty", "opening…"));
        try {
          const mount = await load();
          b.replaceChildren();
          const api = mount(b, ctx);
          if (api && api.take) takers.set(id, api.take);
        } catch {
          // a new version went up and the old file's gone: a reload fixes it
          b.replaceChildren(el("p", "appEmpty", "couldn't open this. reload the page to try again."));
        }
      },
    };
  }
  const APPS: AppDef[] = [
    { id: "music", title: "music", size: { w: 0.78, h: 0.8 }, min: { w: 320, h: 220 }, body: body("music"), desktop: true },
    { id: "timer", title: "timer", size: { w: 0.6, h: 0.62 }, min: { w: 280, h: 200 }, body: body("timer"), desktop: true, onShow: () => paintTimer() },
    // the everyday ones: each fetched the first time it's opened
    lazy("regulars", "regulars", { w: 0.56, h: 0.8 }, { w: 300, h: 300 }, () => import("./apps/regulars").then((m) => m.mountRegulars)),
    lazy("mail", "mail", { w: 0.74, h: 0.82 }, { w: 340, h: 300 }, () => import("./apps/mail").then((m) => m.mountMail)),
    lazy("guestbook", "guestbook", { w: 0.6, h: 0.8 }, { w: 300, h: 280 }, () => import("./apps/guestbook").then((m) => m.mountGuestbook)),
    lazy("noticeboard", "noticeboard", { w: 0.56, h: 0.8 }, { w: 300, h: 280 }, () => import("./apps/noticeboard").then((m) => m.mountNoticeboard)),
    lazy("mixtapes", "mixtapes", { w: 0.72, h: 0.82 }, { w: 340, h: 300 }, () => import("./apps/mixtapes").then((m) => m.mountMixtapes)),
    lazy("notes", "notes", { w: 0.74, h: 0.8 }, { w: 340, h: 240 }, () => import("./apps/notes").then((m) => m.mountNotes)),
    lazy("tasks", "tasks", { w: 0.6, h: 0.78 }, { w: 320, h: 240 }, () => import("./apps/tasks").then((m) => m.mountTasks)),
    lazy("journal", "journal", { w: 0.7, h: 0.8 }, { w: 340, h: 260 }, () => import("./apps/journal").then((m) => m.mountJournal)),
    lazy("calendar", "calendar", { w: 0.76, h: 0.84 }, { w: 340, h: 300 }, () => import("./apps/calendar").then((m) => m.mountCalendar)),
    lazy("files", "files", { w: 0.72, h: 0.76 }, { w: 340, h: 240 }, () => import("./apps/files").then((m) => m.mountFiles)),
    lazy("stats", "stats", { w: 0.64, h: 0.8 }, { w: 320, h: 300 }, () => import("./apps/stats").then((m) => m.mountStats)),
    lazy("calculator", "calculator", { w: 0.46, h: 0.66 }, { w: 260, h: 300 }, () => import("./apps/calculator").then((m) => m.mountCalculator)),
    { id: "look", title: "look", size: { w: 0.62, h: 0.78 }, min: { w: 300, h: 220 }, body: body("look"), desktop: true },
    lazy("solitaire", "solitaire", { w: 0.78, h: 0.86 }, { w: 360, h: 340 }, () => import("./apps/games/solitaire").then((m) => m.mountSolitaire)),
    lazy("minesweeper", "minesweeper", { w: 0.6, h: 0.8 }, { w: 300, h: 340 }, () => import("./apps/games/minesweeper").then((m) => m.mountMinesweeper)),
    lazy("chess", "chess", { w: 0.6, h: 0.9 }, { w: 300, h: 380 }, () => import("./apps/games/board").then((m) => m.mountChess)),
    lazy("reversi", "reversi", { w: 0.56, h: 0.88 }, { w: 300, h: 360 }, () => import("./apps/games/board").then((m) => m.mountReversi)),
    lazy("pet", "pet", { w: 0.5, h: 0.72 }, { w: 280, h: 320 }, () => import("./apps/pet/pet").then((m) => m.mountPet)),
    lazy("terminal", "terminal", { w: 0.66, h: 0.7 }, { w: 300, h: 220 }, () => import("./apps/terminal/terminal").then((m) => m.mountTerminal)),
    { id: "games", title: "tavli", size: { w: 0.7, h: 0.86 }, min: { w: 320, h: 260 }, body: body("games"), desktop: true, onShow: () => onShow("games") },
    {
      id: "settings",
      title: "settings",
      size: { w: 0.66, h: 0.74 },
      min: { w: 320, h: 240 },
      desktop: true,
      // only fetched the first time it's opened
      mount: async (b) => {
        const { mountSettings } = await import("./os/settingsApp");
        mountSettings(b, { openAccount, signedIn, vault });
      },
    },
  ];
  const ids = APPS.map((a) => a.id);
  const desk = stored<DeskState>("sukepuyagi.desk", { order: ["music"], wins: {}, opened: 0 }, (r) => cleanDesk(r, ids));
  const wins = createWindows({
    desk: desktop,
    apps: APPS,
    state: desk,
    sfx,
    narrow: () => narrow.matches,
    onLayout,
    onChange: () => paintTasks(),
  });
  narrow.addEventListener("change", () => wins.placeAll());

  // ── desktop icons and folders (os/desktop.ts) ──
  const coarse = matchMedia("(pointer: coarse)");
  const desk2 = createDesktop({
    desktop,
    list: q<HTMLElement>(".deskIcons"),
    apps: APPS.filter((a) => a.desktop).map((a) => ({ id: a.id, title: a.title })),
    vault,
    wins,
    coarse: () => coarse.matches,
  });

  // ── the taskbar ──
  const startBtn = q<HTMLButtonElement>(".startBtn");
  const startMenu = q<HTMLElement>(".startMenu");
  const tasks = q<HTMLElement>(".tasks");
  const fullBtn = q<HTMLButtonElement>(".fullBtn");
  const startIcon = el("img");
  startIcon.src = icon("cafe");
  startIcon.alt = "";
  startBtn.prepend(startIcon);
  const menu = (on: boolean) => {
    startMenu.hidden = !on;
    startBtn.setAttribute("aria-expanded", String(on));
  };
  for (const app of APPS) {
    const li = el("li");
    const b = button("menuItem", app.title, () => {
      menu(false);
      wins.open(app.id);
    });
    b.setAttribute("role", "menuitem");
    const img = el("img");
    img.src = icon(app.id);
    img.alt = "";
    b.prepend(img);
    li.append(b);
    startMenu.append(li);
  }
  const folderItem = el("li", "menuSep");
  folderItem.append(
    button("menuItem", "new folder", () => {
      menu(false);
      desk2.newFolder();
    }),
  );
  startMenu.append(folderItem);
  const closeItem = el("li", "menuSep");
  closeItem.append(button("menuItem", "close the laptop", () => open(false)));
  startMenu.append(closeItem);
  startBtn.addEventListener("click", () => menu(startMenu.hidden));
  root.addEventListener("pointerdown", (e) => {
    if (!startMenu.hidden && !(e.target as HTMLElement).closest(".startMenu, .startBtn")) menu(false);
  });
  function paintTasks() {
    const t = wins.top();
    tasks.replaceChildren(
      ...wins.order.map((id) => {
        const b = button("task", wins.title(id), () => (wins.top() === id ? wins.minimise(id) : wins.focus(id)));
        const img = el("img");
        img.src = icon(id);
        img.alt = "";
        b.prepend(img);
        b.setAttribute("aria-pressed", String(t === id));
        return b;
      }),
    );
    for (const b of desktop.querySelectorAll<HTMLElement>(".deskIcon")) b.dataset.open = String(wins.isOpen(b.dataset.app ?? `folder:${b.dataset.folder}`));
  }
  const setFull = (on: boolean) => {
    full = on;
    root.dataset.full = String(on);
    fullBtn.setAttribute("aria-pressed", String(on));
    fullBtn.textContent = on ? "window" : "full";
    onFull(on && isOpen);
    // the screen changes size once the css settles
    window.setTimeout(onLayout, 30);
  };
  fullBtn.addEventListener("click", () => setFull(!full));

  // ── opening and closing ──
  const open = (on: boolean) => {
    if (on === isOpen) return;
    isOpen = on;
    root.dataset.open = String(on);
    root.setAttribute("aria-hidden", String(!on));
    menu(false);
    if (on) {
      if (settings.value.openFull && !full) setFull(true);
      if (settings.value.restore) wins.restore();
      else for (const id of wins.order) wins.close(id);
      sfx("boot");
      if (kit.extras.boot) boot(display, root.dataset.motion === "less");
    }
    onFull(full && on);
    // the screen is mid-flip for a moment: the video waits till it's settled
    root.dataset.settled = "false";
    clearTimeout(settling);
    settling = window.setTimeout(() => {
      root.dataset.settled = String(on);
      onLayout();
    }, root.dataset.motion === "less" ? 0 : FLIP_MS);
    onOpen(on);
    onLayout();
  };
  q<HTMLButtonElement>(".lapClose").addEventListener("click", () => open(false));

  // ── keys, while it's open and you're not typing ──
  window.addEventListener("keydown", (e) => {
    if (!isOpen || !e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
    const front = wins.top();
    const desktopApps = APPS.filter((a) => a.desktop);
    const n = /^Digit([0-9])$/.exec(e.code);
    const at = n ? (n[1] === "0" ? 9 : +n[1] - 1) : -1;
    if (n && desktopApps[at]) wins.open(desktopApps[at].id);
    else if (e.code === "KeyW" && front) wins.close(front);
    else if (e.code === "KeyM" && front) wins.minimise(front);
    else if (e.code === "Period") wins.cycle();
    else if (e.code === "KeyF") setFull(!full);
    else return;
    e.preventDefault();
  });

  // ── the tray: time, and the timer when it's going ──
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
    if (isOpen && wins.showing("timer")) paintTimer();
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
  // what this focus is for: said back when it ends ("focus done: …")
  const tGoal = el("input", "appField tGoal");
  tGoal.placeholder = "what's this focus for?";
  tGoal.maxLength = 120;
  tGoal.setAttribute("aria-label", "goal for this focus");
  tGoal.addEventListener("change", () => {
    timer.setTask(tGoal.value);
    paintTimer();
  });
  tGoal.addEventListener("keydown", (e) => {
    if (e.key === "Enter") tGoal.blur();
  });
  tFace.append(tPhase, tTime, tRounds, tKeys, tGoal);
  timerApp.append(tFace, tSet);
  function paintTimer() {
    tPhase.textContent = timer.task ? `${PHASE_NAME[timer.phase]} · ${timer.task}` : PHASE_NAME[timer.phase];
    if (document.activeElement !== tGoal) tGoal.value = timer.task ?? "";
    tGoal.hidden = timer.phase !== "focus";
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
  const extras = extrasUi(
    () => kit.extras,
    (x) => change({ extras: { ...kit.extras, ...x } }),
    {
      owned: owns,
      price: (item) => PRICES[item as SpecialId] ?? 0,
      balance: () => aura.balance,
      buy: (item, done) => aura.buy(item as SpecialId, done),
    },
  );
  lookApp.append(extras.el);
  aura.onChange(() => {
    extras.paint();
    paintKit();
  });
  createSaver(display, () => ({ saver: usable(SAVERS, kit.extras.saver, owns) ? kit.extras.saver : "none", minutes: kit.extras.saverMin, open: isOpen, reduce: root.dataset.motion === "less" }));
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
  paintSettings();
  paintLook();
  paintTimer();
  paintTasks();
  tick();

  // a notice in the desktop's corner (reminders), gone after a while or a click
  const toasts = el("div", "osToasts");
  toasts.setAttribute("role", "status");
  toasts.setAttribute("aria-live", "polite");
  desktop.append(toasts);
  const notify = (text: string) => {
    const t = button("osToast", text, () => t.remove());
    toasts.append(t);
    while (toasts.children.length > 3) toasts.firstElementChild?.remove();
    sfx("open");
    window.setTimeout(() => t.remove(), 12_000);
  };

  return {
    open,
    notify,
    get isOpen() {
      return isOpen;
    },
    get full() {
      return full;
    },
    // the app in front, if any
    get app() {
      return wins.top() as AppId | null;
    },
    show: (id: AppId) => wins.open(id),
    // where the video should sit: in the music window while it's in front,
    // in the desktop's corner otherwise
    slot(): DOMRect | null {
      if (!isOpen || root.dataset.settled !== "true") return null;
      const inFront = wins.top() === "music" && wins.showing("music");
      return q<HTMLElement>(inFront ? ".ytSlot" : ".ytCorner").getBoundingClientRect();
    },
  };
}
