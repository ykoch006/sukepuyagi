import { DEFAULT_LOOK, FACES, GLASSES, HAIR_STYLES, HATS, OUTFITS, type Appearance } from "./character";

// the choices the editor offers, and keeping your look between visits

export const SKINS = ["#f6e0d0", "#ecd2be", "#dcb89c", "#c49474", "#9a6a4c", "#6e4a34"];
export const HAIRS = ["#0c0c11", "#2a1a10", "#4a2c1c", "#8a5a34", "#c9a36a", "#d9d2c6", "#6a6e78", "#7a2e2e", "#2e3a6a", "#c47a9a"];
export const CLOTHES = ["#1c2130", "#2f4a3a", "#5b3a3a", "#3a4660", "#6a5a48", "#c9bfa8", "#e9e2d0", "#4a4650", "#8a6a3a", "#2a2a2e"];
export const ACCENTS = ["#b8452e", "#d9a441", "#3f7a5a", "#2c5a8a", "#e8e0cc", "#1c1d22", "#c47a9a", "#7a5aa0", "#8aa0b4", "#5a3a2a"];
export const BAG = "#2a2c33";

const STORE = "sukepuyagi.look";

export function loadLook(): Appearance {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...DEFAULT_LOOK, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_LOOK };
}

export function saveLook(look: Appearance) {
  try {
    localStorage.setItem(STORE, JSON.stringify(look));
  } catch {}
}

const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

// a random but wearable look: accessories now and then, not all at once
export function shuffleLook(): Appearance {
  return {
    skin: pick(SKINS),
    hair: pick(HAIRS),
    coat: pick(CLOTHES),
    accent: pick(ACCENTS),
    hairStyle: pick(HAIR_STYLES),
    face: pick(FACES),
    outfit: pick(OUTFITS),
    glasses: Math.random() < 0.35 ? pick(GLASSES.slice(1)) : "none",
    hat: Math.random() < 0.3 ? pick(HATS.slice(1)) : "none",
    headphones: Math.random() < 0.25,
    scarf: Math.random() < 0.2,
    earrings: Math.random() < 0.2,
    freckles: Math.random() < 0.2,
    bag: Math.random() < 0.5 ? BAG : undefined,
  };
}
