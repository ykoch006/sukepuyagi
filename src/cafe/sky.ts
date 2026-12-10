// the sky follows the real time in the uk: night, dawn, day, golden hour, dusk
// and the blue hour after, with sunrise and sunset moving through the year as
// they do in london. everyone sees the same sky.

import * as THREE from "three";

type Key = { top: string; mid: string; glow: string; low: string; fog: string; hemi: string; ground: string; light: number };

const NIGHT: Key = { top: "#080c20", mid: "#121834", glow: "#222846", low: "#1c2036", fog: "#1c1e32", hemi: "#4c5484", ground: "#2a2622", light: 0.72 };
const PREDAWN: Key = { top: "#121836", mid: "#2a2e58", glow: "#6a5a84", low: "#3a3450", fog: "#383450", hemi: "#6a6a98", ground: "#3a3028", light: 0.82 };
const DAWN: Key = { top: "#34548a", mid: "#7a88b4", glow: "#f2b092", low: "#c8a0a0", fog: "#a094a8", hemi: "#b4aac8", ground: "#6a5848", light: 1.1 };
const DAY: Key = { top: "#4a7cbc", mid: "#86acd6", glow: "#cfe0ee", low: "#dde6ee", fog: "#b4c0cc", hemi: "#c6d2e6", ground: "#8a7a66", light: 1.35 };
const GOLDEN: Key = { top: "#4668a0", mid: "#8a94b8", glow: "#f6c88c", low: "#e8b88c", fog: "#c0a8a0", hemi: "#d0bca8", ground: "#8a6a50", light: 1.2 };
const DUSK: Key = { top: "#1a2044", mid: "#5e5486", glow: "#e88c7a", low: "#fac890", fog: "#8e6e86", hemi: "#a08cb4", ground: "#7a5e4c", light: 1.05 };
const BLUE: Key = { top: "#10163a", mid: "#2c3060", glow: "#5a4a7a", low: "#3a3456", fog: "#38324e", hemi: "#6a6a9c", ground: "#3a3028", light: 0.85 };

// hours of daylight in london through the year: about 7.8 in late december, 16.6 in late june
function sunTimes(now: Date) {
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const day = (now.getTime() - start) / 86400000;
  const length = 12.2 + 4.4 * Math.cos((2 * Math.PI * (day - 172)) / 365);
  // solar noon in london is close to 12:00 utc all year
  const noon = 12.05;
  return { rise: noon - length / 2, set: noon + length / 2 };
}

// the keyframes for today, in utc hours
function keys(now: Date): [number, Key][] {
  const { rise, set } = sunTimes(now);
  return [
    [rise - 1.6, NIGHT],
    [rise - 0.6, PREDAWN],
    [rise + 0.4, DAWN],
    [rise + 1.6, DAY],
    [set - 1.4, DAY],
    [set - 0.4, GOLDEN],
    [set + 0.4, DUSK],
    [set + 1.2, BLUE],
    [set + 2.2, NIGHT],
  ];
}

const ca = new THREE.Color();
const cb = new THREE.Color();
const mix = (a: string, b: string, t: number) => "#" + ca.set(a).lerp(cb.set(b), t).getHexString();

function at(now: Date): Key {
  const h = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  const k = keys(now);
  if (h <= k[0][0] || h >= k[k.length - 1][0]) return NIGHT;
  let i = 0;
  while (h > k[i + 1][0]) i++;
  const [h0, a] = k[i];
  const [h1, b] = k[i + 1];
  const t = (h - h0) / (h1 - h0);
  const s = t * t * (3 - 2 * t);
  return {
    top: mix(a.top, b.top, s),
    mid: mix(a.mid, b.mid, s),
    glow: mix(a.glow, b.glow, s),
    low: mix(a.low, b.low, s),
    fog: mix(a.fog, b.fog, s),
    hemi: mix(a.hemi, b.hemi, s),
    ground: mix(a.ground, b.ground, s),
    light: a.light + (b.light - a.light) * s,
  };
}

// the sky cylinder's texture, repainted as the hour moves on
const canvas = document.createElement("canvas");
canvas.width = 2;
canvas.height = 64;
export const skyTexture = new THREE.CanvasTexture(canvas);
skyTexture.colorSpace = THREE.SRGBColorSpace;
skyTexture.magFilter = skyTexture.minFilter = THREE.LinearFilter;

function paint(k: Key) {
  const g = canvas.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  // the cylinder runs from 30 m below the horizon to 270 m above it, so the
  // skyline sits 90% of the way down: the glow goes just above that
  grad.addColorStop(0, k.top);
  grad.addColorStop(0.45, k.mid);
  grad.addColorStop(0.7, mix(k.mid, k.glow, 0.55));
  grad.addColorStop(0.84, k.glow);
  grad.addColorStop(0.91, k.low);
  grad.addColorStop(1, mix(k.low, "#000000", 0.4));
  g.fillStyle = grad;
  g.fillRect(0, 0, 2, 64);
  skyTexture.needsUpdate = true;
}

// set the sky, haze and daylight for the time now. cheap; call it every few seconds
export function applySky(scene: THREE.Scene, now = new Date()) {
  const k = at(now);
  paint(k);
  if (scene.fog instanceof THREE.Fog) scene.fog.color.set(k.fog);
  if (scene.background instanceof THREE.Color) scene.background.set(k.top);
  scene.traverse((o) => {
    if (o instanceof THREE.HemisphereLight) {
      o.color.set(k.hemi);
      o.groundColor.set(k.ground);
      o.intensity = k.light;
    }
  });
}

// what to call this part of the day (for the status line, say)
export function partOfDay(now = new Date()) {
  const h = now.getUTCHours() + now.getUTCMinutes() / 60;
  const { rise, set } = sunTimes(now);
  if (h < rise - 0.6 || h > set + 1.6) return "night";
  if (h < rise + 1) return "dawn";
  if (h < set - 1) return "day";
  if (h < set + 0.6) return "dusk";
  return "evening";
}
