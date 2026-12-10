// how your laptop looks: the wallpaper on its screen, the lid colour and sticker
// (which the room sees on your laptop), and the highlight colour of its screens.
// kept in this browser only; a picture of your own never leaves it.

import type { Sticker } from "../cafe/character";
import { cleanExtras, EXTRA_DEFAULTS, type Extras } from "./os/cosmetics";

export type Wallpaper = { kind: "preset"; id: string } | { kind: "color"; color: string } | { kind: "image"; src: string };
export type Kit = { wallpaper: Wallpaper; lid: string; sticker: Sticker; accent: string; extras: Extras };

// each preset: a css background, and the colour its glow gives off in the café
export const WALLPAPERS: { id: string; name: string; css: string; tint: string }[] = [
  { id: "dusk", name: "dusk", css: "linear-gradient(180deg, #2b1d3a 0%, #7a3f5a 45%, #c46b5a 72%, #f1b26b 100%)", tint: "#f0b49a" },
  {
    id: "rain",
    name: "rain",
    css: "repeating-linear-gradient(100deg, rgba(255,255,255,0.05) 0 1px, transparent 1px 13px), linear-gradient(180deg, #18222d, #33485a)",
    tint: "#9fb8d6",
  },
  {
    id: "night",
    name: "night",
    css: "radial-gradient(circle at 72% 26%, #f5e9c8 0 2.2%, rgba(245,233,200,0.18) 2.6% 5%, transparent 5.5%), radial-gradient(circle at 20% 40%, #fff 0 0.25%, transparent 0.35%), radial-gradient(circle at 44% 18%, #fff 0 0.2%, transparent 0.3%), radial-gradient(circle at 86% 62%, #fff 0 0.2%, transparent 0.3%), linear-gradient(180deg, #0b1026, #24305a)",
    tint: "#aab8ff",
  },
  { id: "matcha", name: "matcha", css: "linear-gradient(135deg, #b8d1a6, #6f8f60 60%, #4b6642)", tint: "#c8e6b4" },
  {
    id: "sakura",
    name: "sakura",
    css: "radial-gradient(#f2b8c6 17%, transparent 19%) 0 0 / 26px 26px, radial-gradient(#f6cdd7 12%, transparent 14%) 13px 13px / 26px 26px, #f8ecee",
    tint: "#ffd6e0",
  },
  {
    id: "grid",
    name: "grid",
    css: "linear-gradient(rgba(127,211,160,0.18) 1px, transparent 1px) 0 0 / 22px 22px, linear-gradient(90deg, rgba(127,211,160,0.18) 1px, transparent 1px) 0 0 / 22px 22px, #0d1416",
    tint: "#8fe0b0",
  },
  { id: "paper", name: "paper", css: "#e9e1d0", tint: "#fff3dc" },
  { id: "ink", name: "ink", css: "#101114", tint: "#8ea3c4" },
  { id: "tatami", name: "tatami", css: "repeating-linear-gradient(90deg, rgba(0,0,0,0.06) 0 2px, transparent 2px 28px), linear-gradient(180deg, #c9b48a, #a8945f)", tint: "#e6d6a8" },
  {
    id: "lanterns",
    name: "lanterns",
    css: "radial-gradient(circle at 25% 30%, #f2a14e 0 4%, rgba(242,161,78,0.25) 5% 9%, transparent 10%), radial-gradient(circle at 70% 22%, #f2c14e 0 3.5%, rgba(242,193,78,0.2) 4.5% 8%, transparent 9%), linear-gradient(180deg, #120c18, #2c1a2a)",
    tint: "#f2b06e",
  },
];

export const LIDS = ["#3b3e45", "#c9ccd2", "#1d1f24", "#e8dcc6", "#9cb7c9", "#c98f8f", "#7d9a78", "#5b4a7a"];
export const ACCENTS = ["#7fd3a0", "#f0a6c0", "#8fb8ff", "#f2c14e", "#e6dcc8"];

const STORE = "sukepuyagi.laptop";
const DEFAULT_KIT: Kit = { wallpaper: { kind: "preset", id: "rain" }, lid: LIDS[0], sticker: "none", accent: ACCENTS[0], extras: EXTRA_DEFAULTS };

export function loadKit(): Kit {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const k = { ...DEFAULT_KIT, ...JSON.parse(raw) };
      return { ...k, extras: cleanExtras(k.extras) };
    }
  } catch {}
  return structuredClone(DEFAULT_KIT);
}

// false if it didn't fit (a big picture can be too much for the browser's storage)
export function saveKit(kit: Kit) {
  try {
    localStorage.setItem(STORE, JSON.stringify(kit));
    return true;
  } catch {
    return false;
  }
}

export function wallpaperCss(w: Wallpaper) {
  if (w.kind === "color") return w.color;
  if (w.kind === "image") return `center / cover no-repeat url("${w.src}")`;
  return (WALLPAPERS.find((p) => p.id === w.id) ?? WALLPAPERS[0]).css;
}

// what colour your screen throws onto the table
export function wallpaperTint(w: Wallpaper) {
  if (w.kind === "color") return w.color;
  if (w.kind === "image") return "#cfe0ff";
  return (WALLPAPERS.find((p) => p.id === w.id) ?? WALLPAPERS[0]).tint;
}

// shrink a picture to screen size so it fits in storage
export function readPicture(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1280 / img.width, 800 / img.height);
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("not a picture"));
    };
    img.src = url;
  });
}
