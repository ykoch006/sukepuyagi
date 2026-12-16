// the sky over the café: it's always night, the same for everyone.

import * as THREE from "three";

type Key = { top: string; mid: string; glow: string; low: string; fog: string; hemi: string; ground: string; light: number };

const NIGHT: Key = { top: "#080c20", mid: "#121834", glow: "#222846", low: "#1c2036", fog: "#1c1e32", hemi: "#4c5484", ground: "#2a2622", light: 0.72 };

const ca = new THREE.Color();
const cb = new THREE.Color();
const mix = (a: string, b: string, t: number) => "#" + ca.set(a).lerp(cb.set(b), t).getHexString();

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

// the café is always open at night: set the sky, haze and light once
export function applySky(scene: THREE.Scene) {
  const k = NIGHT;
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
