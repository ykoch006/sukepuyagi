// the laptop's extra looks: chassis, keys, bezel, stickers on the bezel,
// icon style, cursors, screensavers and the boot screen. most are free; a
// few are aura-shop pieces (ids in shared/aura.json, bought like hats: the
// server checks the balance when you're signed in). kept with the kit, in
// this browser. everything is drawn here: no pictures to download.

import { icon } from "./icons";

export type Extras = {
  chassis: string;
  keys: string;
  bezel: string; // "" matches the lid
  stickers: string[];
  icons: string;
  cursor: string;
  saver: string;
  saverMin: number;
  boot: boolean;
};
export const EXTRA_DEFAULTS: Extras = { chassis: "classic", keys: "#2a2c31", bezel: "", stickers: [], icons: "colour", cursor: "system", saver: "none", saverMin: 5, boot: true };

// each choice; item: the shop piece it needs, if any
type Choice = { id: string; name: string; item?: string };
export const CHASSIS: Choice[] = [
  { id: "classic", name: "classic" },
  { id: "slim", name: "slim" },
  { id: "rounded", name: "rounded" },
  { id: "rugged", name: "rugged", item: "chassis-rugged" },
  { id: "retro", name: "retro beige", item: "chassis-retro" },
];
export const STICKER_MARKS = ["✦", "♥", "☾", "✿", "♪", "☕", "★", "☁"];
export const ICON_STYLES: Choice[] = [
  { id: "colour", name: "colour" },
  { id: "mono", name: "mono" },
  { id: "sepia", name: "sepia" },
  { id: "neon", name: "neon", item: "icons-neon" },
];
export const CURSORS: Choice[] = [
  { id: "system", name: "the usual" },
  { id: "pixel", name: "pixel arrow" },
  { id: "pencil", name: "pencil" },
  { id: "paw", name: "paw", item: "cursor-paw" },
];
export const SAVERS: Choice[] = [
  { id: "none", name: "none" },
  { id: "clock", name: "drifting clock" },
  { id: "stars", name: "starfield" },
  { id: "steam", name: "steam", item: "saver-steam" },
  { id: "cups", name: "bouncing cup", item: "saver-cups" },
];
export const KEY_COLOURS = ["#2a2c31", "#e8e2d4", "#7d9a78", "#c98f8f", "#8fb8ff", "#f2c14e"];

export const cleanExtras = (r: any): Extras => ({
  chassis: CHASSIS.some((c) => c.id === r?.chassis) ? r.chassis : EXTRA_DEFAULTS.chassis,
  keys: /^#[0-9a-f]{6}$/i.test(r?.keys) ? r.keys : EXTRA_DEFAULTS.keys,
  bezel: /^#[0-9a-f]{6}$/i.test(r?.bezel) ? r.bezel : "",
  stickers: Array.isArray(r?.stickers) ? r.stickers.filter((s: unknown) => STICKER_MARKS.includes(s as string)).slice(0, 3) : [],
  icons: ICON_STYLES.some((c) => c.id === r?.icons) ? r.icons : EXTRA_DEFAULTS.icons,
  cursor: CURSORS.some((c) => c.id === r?.cursor) ? r.cursor : EXTRA_DEFAULTS.cursor,
  saver: SAVERS.some((c) => c.id === r?.saver) ? r.saver : EXTRA_DEFAULTS.saver,
  saverMin: [1, 3, 5, 10, 20].includes(r?.saverMin) ? r.saverMin : EXTRA_DEFAULTS.saverMin,
  boot: typeof r?.boot === "boolean" ? r.boot : true,
});

// a choice you can use: free, or owned
export const usable = (list: Choice[], id: string, owned: (item: string) => boolean) => {
  const c = list.find((x) => x.id === id);
  return !!c && (!c.item || owned(c.item));
};

// pixel cursors, drawn like the icons (16 by 16, hotspot top left)
const CURSOR_ART: Record<string, string> = { pixel: "cur-pixel", pencil: "cur-pencil", paw: "cur-paw" };
export const cursorCss = (id: string) => (CURSOR_ART[id] ? `url("${icon(CURSOR_ART[id])}") 1 1, auto` : "");

// put the look on the laptop: data attributes and css variables only
export function applyExtras(root: HTMLElement, display: HTMLElement, x: Extras, owned: (item: string) => boolean) {
  root.dataset.chassis = usable(CHASSIS, x.chassis, owned) ? x.chassis : "classic";
  root.style.setProperty("--keys", x.keys);
  if (x.bezel) root.style.setProperty("--bezel", x.bezel);
  else root.style.removeProperty("--bezel");
  root.dataset.icons = usable(ICON_STYLES, x.icons, owned) ? x.icons : "colour";
  display.style.cursor = usable(CURSORS, x.cursor, owned) ? cursorCss(x.cursor) : "";
  let marks = root.querySelector<HTMLElement>(".bezelStickers");
  if (!marks) {
    marks = document.createElement("div");
    marks.className = "bezelStickers";
    marks.setAttribute("aria-hidden", "true");
    root.querySelector(".lid")?.append(marks);
  }
  marks.replaceChildren(...x.stickers.map((s) => Object.assign(document.createElement("span"), { textContent: s })));
}

// ── the boot screen: a second or so of the café's own logo ──
export function boot(display: HTMLElement, reduce: boolean) {
  const b = document.createElement("div");
  b.className = "bootScreen";
  b.setAttribute("aria-hidden", "true");
  b.innerHTML = `<div class="bootLogo">☕ café os</div><div class="bootBar"><i></i></div>`;
  display.append(b);
  window.setTimeout(() => b.classList.add("bootDone"), reduce ? 200 : 1100);
  window.setTimeout(() => b.remove(), reduce ? 400 : 1500);
}

// ── screensavers: after a quiet while with the laptop open. drawn at 20
// frames a second at most, and gone at the first touch of anything ──
export function createSaver(display: HTMLElement, get: () => { saver: string; minutes: number; open: boolean; reduce: boolean }) {
  let last = Date.now();
  let on: { stop: () => void } | null = null;
  const wake = () => {
    last = Date.now();
    if (on) {
      on.stop();
      on = null;
    }
  };
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) display.addEventListener(e, wake, { passive: true });
  window.addEventListener("keydown", wake);
  window.setInterval(() => {
    const s = get();
    if (!s.open || s.saver === "none" || document.hidden) return void (on && wake());
    if (!on && Date.now() - last > s.minutes * 60_000) on = start(s.saver, s.reduce);
  }, 5000);

  function start(kind: string, reduce: boolean) {
    const c = document.createElement("canvas");
    c.className = "saver";
    c.setAttribute("aria-hidden", "true");
    display.append(c);
    const g = c.getContext("2d")!;
    const W = (c.width = Math.max(320, Math.round(display.clientWidth / 2)));
    const H = (c.height = Math.max(200, Math.round(display.clientHeight / 2)));
    const rnd = (n: number) => Math.random() * n;
    const stars = Array.from({ length: 90 }, () => ({ x: rnd(2) - 1, y: rnd(2) - 1, z: rnd(1) + 0.05 }));
    const puffs = Array.from({ length: 24 }, () => ({ x: rnd(W), y: H + rnd(H), r: 8 + rnd(20), v: 0.3 + rnd(0.6) }));
    const cup = { x: rnd(W - 40), y: rnd(H - 30), dx: 1.4, dy: 1.1, hue: 0 };
    let t = 0;
    let raf = 0;
    let at = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - at < 50) return;
      at = now;
      t++;
      g.fillStyle = kind === "steam" ? "rgba(20,16,14,0.25)" : "rgba(5,6,10,0.35)";
      g.fillRect(0, 0, W, H);
      if (kind === "clock" || reduce) {
        g.fillStyle = "#05060a";
        g.fillRect(0, 0, W, H);
        g.fillStyle = "#cfd6e6";
        g.font = `${Math.round(H / 6)}px monospace`;
        g.textAlign = "center";
        const x = W / 2 + Math.sin(t / 90) * W * 0.25;
        const y = H / 2 + Math.cos(t / 110) * H * 0.25;
        g.fillText(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), x, y);
      } else if (kind === "stars") {
        g.fillStyle = "#fff";
        for (const s of stars) {
          s.z -= 0.01;
          if (s.z <= 0.02) Object.assign(s, { x: rnd(2) - 1, y: rnd(2) - 1, z: 1 });
          const px = W / 2 + (s.x / s.z) * W * 0.5;
          const py = H / 2 + (s.y / s.z) * H * 0.5;
          const r = Math.max(0.5, 1.6 - s.z * 1.4);
          g.fillRect(px, py, r, r);
        }
      } else if (kind === "steam") {
        for (const p of puffs) {
          p.y -= p.v;
          p.x += Math.sin((p.y + t) / 30) * 0.4;
          if (p.y < -p.r) Object.assign(p, { y: H + p.r, x: rnd(W) });
          g.fillStyle = "rgba(240,230,215,0.06)";
          g.beginPath();
          g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          g.fill();
        }
      } else if (kind === "cups") {
        cup.x += cup.dx;
        cup.y += cup.dy;
        if (cup.x < 0 || cup.x > W - 40) ((cup.dx *= -1), (cup.hue += 70));
        if (cup.y < 0 || cup.y > H - 30) ((cup.dy *= -1), (cup.hue += 70));
        g.fillStyle = "#05060a";
        g.fillRect(0, 0, W, H);
        g.fillStyle = `hsl(${cup.hue % 360} 70% 65%)`;
        g.fillRect(cup.x, cup.y + 6, 28, 22);
        g.fillRect(cup.x + 28, cup.y + 11, 6, 3);
        g.fillRect(cup.x + 31, cup.y + 11, 3, 10);
        g.fillRect(cup.x + 28, cup.y + 19, 6, 3);
        g.fillRect(cup.x + 8, cup.y - 4 + Math.sin(t / 6) * 2, 3, 7);
        g.fillRect(cup.x + 16, cup.y - 6 + Math.cos(t / 6) * 2, 3, 8);
      }
    };
    raf = requestAnimationFrame(draw);
    return {
      stop() {
        cancelAnimationFrame(raf);
        c.remove();
      },
    };
  }
  return { wake };
}

// ── the look app's extra sections ──
type Shop = { owned: (item: string) => boolean; price: (item: string) => number; balance: () => number; buy: (item: string, done: (ok: boolean) => void) => void };
export function extrasUi(get: () => Extras, set: (x: Partial<Extras>) => void, shop: Shop) {
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const wrap = mk("div", "lookExtras");
  const note = mk("p", "lookAside");
  note.setAttribute("aria-live", "polite");
  const rows: (() => void)[] = [];
  const section = (title: string, ...kids: HTMLElement[]) => {
    const s = mk("div", "lookSection");
    s.append(mk("h3", "", title), ...kids);
    wrap.append(s);
  };
  // a row of named choices; shop pieces show their price until they're yours
  const words = (list: Choice[], key: "chassis" | "icons" | "cursor" | "saver") => {
    const row = mk("div", "words");
    for (const c of list) {
      const b = mk("button", "word") as HTMLButtonElement;
      b.type = "button";
      b.addEventListener("click", () => {
        if (c.item && !shop.owned(c.item)) {
          if (shop.balance() < shop.price(c.item)) return void (note.textContent = `${c.name} is ${shop.price(c.item)} aura. you have ${shop.balance()}: aura comes from sitting in the café.`);
          if (!confirm(`buy ${c.name} for ${shop.price(c.item)} aura?`)) return;
          shop.buy(c.item, (ok) => {
            note.textContent = ok ? `${c.name} is yours.` : "that didn't go through.";
            if (ok) set({ [key]: c.id });
            paint();
          });
          return;
        }
        set({ [key]: c.id });
        paint();
      });
      row.append(b);
      rows.push(() => {
        const locked = !!c.item && !shop.owned(c.item);
        b.textContent = locked ? `${c.name} · ${shop.price(c.item!)} aura` : c.name;
        b.dataset.locked = String(locked);
        b.setAttribute("aria-pressed", String(get()[key] === c.id));
      });
    }
    return row;
  };
  const dots = (colours: string[], key: "keys" | "bezel", extra?: HTMLElement) => {
    const row = mk("div", "swatches");
    for (const c of colours) {
      const b = mk("button", "dot") as HTMLButtonElement;
      b.type = "button";
      b.style.background = c;
      b.setAttribute("aria-label", `${key} ${c}`);
      b.addEventListener("click", () => (set({ [key]: c }), paint()));
      row.append(b);
      rows.push(() => b.setAttribute("aria-pressed", String(get()[key] === c)));
    }
    if (extra) row.append(extra);
    return row;
  };
  section("chassis", words(CHASSIS, "chassis"));
  section("keys", dots(KEY_COLOURS, "keys"));
  const same = mk("button", "word", "same as the lid") as HTMLButtonElement;
  same.type = "button";
  same.addEventListener("click", () => (set({ bezel: "" }), paint()));
  rows.push(() => same.setAttribute("aria-pressed", String(!get().bezel)));
  section("bezel", dots(["#111216", "#e8e2d4", "#3b3e45", "#5b4a7a"], "bezel", same));
  const marks = mk("div", "words");
  for (const s of STICKER_MARKS) {
    const b = mk("button", "word", s) as HTMLButtonElement;
    b.type = "button";
    b.setAttribute("aria-label", `sticker ${s}`);
    b.addEventListener("click", () => {
      const now = get().stickers;
      set({ stickers: now.includes(s) ? now.filter((x) => x !== s) : [...now, s].slice(-3) });
      paint();
    });
    marks.append(b);
    rows.push(() => b.setAttribute("aria-pressed", String(get().stickers.includes(s))));
  }
  section("stickers on the bezel (up to three)", marks);
  section("icons", words(ICON_STYLES, "icons"));
  section("cursor", words(CURSORS, "cursor"));
  const after = mk("select", "appField") as HTMLSelectElement;
  after.setAttribute("aria-label", "screensaver after");
  for (const m of [1, 3, 5, 10, 20]) after.append(Object.assign(mk("option", "", `after ${m} min`), { value: String(m) }));
  after.addEventListener("change", () => set({ saverMin: Number(after.value) }));
  rows.push(() => (after.value = String(get().saverMin)));
  section("screensaver", words(SAVERS, "saver"), after);
  const bootBox = mk("label", "appCheck");
  const bootIn = mk("input") as HTMLInputElement;
  bootIn.type = "checkbox";
  bootIn.addEventListener("change", () => set({ boot: bootIn.checked }));
  bootBox.append(bootIn, mk("span", "", "boot screen when the lid opens (its sound follows settings › sounds)"));
  rows.push(() => (bootIn.checked = get().boot));
  section("starting up", bootBox);
  wrap.append(note);
  const paint = () => rows.forEach((f) => f());
  paint();
  return { el: wrap, paint };
}
