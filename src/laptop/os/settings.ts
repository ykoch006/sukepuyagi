// settings that reach beyond the laptop: how fast the café draws, motion, text
// size, the laptop's theme and sounds. kept with the other personal data
// (store.ts). the settings app itself is in settingsApp.ts and only loads when
// it's opened.

import { THEME_IDS, type ThemeId } from "./themes";
import { bool, defined, pickOne, stored } from "./store";

export const FPS = ["max", "60", "30", "20"] as const;
export const BG_FPS = ["8", "4", "2"] as const;
export const FULL_FPS = ["same", "15", "5"] as const;
export const TEXT = ["small", "normal", "large"] as const;
export const MOTION = ["system", "reduce", "full"] as const;

export type Settings = {
  theme: ThemeId;
  textSize: (typeof TEXT)[number];
  motion: (typeof MOTION)[number];
  sounds: boolean;
  restore: boolean;
  openFull: boolean;
  // frames a second: with the window focused, in the background, and behind
  // a fullscreen laptop
  fps: (typeof FPS)[number];
  bgFps: (typeof BG_FPS)[number];
  fullFps: (typeof FULL_FPS)[number];
  lowPower: boolean;
};

const DEFAULTS: Settings = {
  theme: "cafe",
  textSize: "normal",
  motion: "system",
  sounds: false,
  restore: true,
  openFull: false,
  fps: "max",
  bgFps: "8",
  fullFps: "15",
  lowPower: false,
};

export const settings = stored<Settings>("sukepuyagi.settings", DEFAULTS, (r) =>
  defined({
    theme: pickOne(r.theme, THEME_IDS),
    textSize: pickOne(r.textSize, TEXT),
    motion: pickOne(r.motion, MOTION),
    sounds: bool(r.sounds),
    restore: bool(r.restore),
    openFull: bool(r.openFull),
    fps: pickOne(r.fps, FPS),
    bgFps: pickOne(r.bgFps, BG_FPS),
    fullFps: pickOne(r.fullFps, FULL_FPS),
    lowPower: bool(r.lowPower),
  }),
);

export { frameRates } from "./rates";

export const reduceMotion = (s: Settings) => s.motion === "reduce" || (s.motion === "system" && matchMedia("(prefers-reduced-motion: reduce)").matches);

export const SHORTCUTS: [string, string][] = [
  ["alt + 1…9, 0", "open the desktop's apps, in order"],
  ["alt + w", "close the front window"],
  ["alt + m", "minimise the front window"],
  ["alt + .", "bring the next window forward"],
  ["alt + f", "fullscreen laptop, or back"],
  ["esc", "close the laptop"],
  ["double-click a title", "maximise, or back"],
];
