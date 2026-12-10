// the counter's menu, and a small low-poly model of each drink. a drink sits
// on the table in front of you when you're seated, and in your hand otherwise.
// models have their base at y = 0 and are about 10-14 cm tall.

import * as THREE from "three";

export type DrinkId =
  | "mr-brown"
  | "freddo"
  | "freddo-sketo"
  | "latte"
  | "cappuccino"
  | "matcha"
  | "strawberry-frappuccino"
  | "turkish"
  | "diet-coke"
  | "frappe";

export const MENU: { id: DrinkId; name: string; note: string }[] = [
  { id: "mr-brown", name: "mr brown", note: "canned coffee, cold" },
  { id: "freddo", name: "freddo espresso", note: "iced, shaken, sweet" },
  { id: "freddo-sketo", name: "freddo espresso sketo", note: "iced, shaken, no sugar" },
  { id: "latte", name: "latte", note: "in a glass" },
  { id: "cappuccino", name: "cappuccino", note: "cup and saucer" },
  { id: "matcha", name: "matcha", note: "whisked, with milk" },
  { id: "strawberry-frappuccino", name: "strawberry & passion tea frappuccino", note: "blended, cream on top" },
  { id: "turkish", name: "turkish coffee", note: "small cup, grounds at the bottom" },
  { id: "diet-coke", name: "diet coke", note: "the can" },
  { id: "frappe", name: "frappé", note: "greek style, all foam" },
];

export const isDrink = (id: unknown): id is DrinkId => MENU.some((m) => m.id === id);
export const drinkName = (id: DrinkId) => MENU.find((m) => m.id === id)?.name ?? id;

const mat = (color: string, opts: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...opts });
const glassMat = () => mat("#dfeef2", { transparent: true, opacity: 0.38, depthWrite: false });
const cyl = (rTop: number, rBot: number, h: number, m: THREE.Material, y: number, segs = 14) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), m);
  o.position.y = y + h / 2;
  return o;
};

function can(body: string, band: string, top = "#c9ccd1") {
  const g = new THREE.Group();
  g.add(cyl(0.031, 0.031, 0.105, mat(body), 0.006));
  g.add(cyl(0.0315, 0.0315, 0.03, mat(band), 0.045));
  // the rims, top and bottom, and a ring pull
  g.add(cyl(0.027, 0.031, 0.006, mat(top), 0));
  g.add(cyl(0.028, 0.031, 0.007, mat(top), 0.111));
  const pull = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.002, 0.008), mat("#9aa0a8"));
  pull.position.set(0, 0.119, 0.008);
  g.add(pull);
  return g;
}

// a clear cup with a drink in it, an optional foam layer, lid and straw
function clearCup(opts: { liquid: string; foam?: string; foamDepth?: number; ice?: boolean; dome?: string; straw?: string; h?: number }) {
  const g = new THREE.Group();
  const h = opts.h ?? 0.125;
  const fill = h * 0.86;
  g.add(cyl(0.04, 0.03, h, glassMat(), 0));
  const foamDepth = opts.foam ? (opts.foamDepth ?? 0.02) : 0;
  g.add(cyl(0.03 + 0.01 * ((fill - foamDepth) / h), 0.028, fill - foamDepth, mat(opts.liquid), 0.003));
  if (opts.foam) g.add(cyl(0.03 + (0.01 * fill) / h - 0.002, 0.03 + (0.01 * (fill - foamDepth)) / h - 0.002, foamDepth, mat(opts.foam), fill - foamDepth + 0.003));
  if (opts.ice)
    for (const [x, y, z] of [
      [0.012, fill - 0.03, 0.006],
      [-0.01, fill - 0.05, -0.01],
      [0.004, fill - 0.07, 0.014],
    ]) {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.016), mat("#e8f4f8", { transparent: true, opacity: 0.6 }));
      cube.position.set(x, y, z);
      cube.rotation.set(0.4, 0.6, 0.2);
      g.add(cube);
    }
  if (opts.dome) {
    // whipped cream under a clear dome lid
    const cream = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(opts.dome));
    cream.position.y = h;
    cream.scale.y = 0.8;
    g.add(cream);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), glassMat());
    lid.position.y = h;
    g.add(lid);
  }
  if (opts.straw) {
    const straw = cyl(0.0045, 0.0045, h + 0.07, mat(opts.straw), 0);
    straw.position.set(0.012, (h + 0.07) / 2 + 0.01, 0);
    straw.rotation.z = -0.16;
    g.add(straw);
  }
  return g;
}

// a cup on a saucer, with a handle
function cupAndSaucer(opts: { cup: string; top: string; ring?: string; r?: number; h?: number; band?: string }) {
  const g = new THREE.Group();
  const r = opts.r ?? 0.038;
  const h = opts.h ?? 0.05;
  g.add(cyl(r * 1.65, r * 1.35, 0.007, mat(opts.cup), 0));
  g.add(cyl(r, r * 0.72, h, mat(opts.cup), 0.007));
  if (opts.band) g.add(cyl(r * 0.97 + 0.001, r * 0.93 + 0.001, h * 0.25, mat(opts.band), 0.007 + h * 0.6));
  const top = new THREE.Mesh(new THREE.CircleGeometry(r * 0.92, 16), mat(opts.top));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.007 + h * 0.9;
  g.add(top);
  if (opts.ring) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.55, r * 0.8, 16), mat(opts.ring));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.007 + h * 0.9 + 0.0005;
    g.add(ring);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(h * 0.28, 0.005, 5, 10), mat(opts.cup));
  handle.position.set(r * 0.95, 0.007 + h * 0.55, 0);
  g.add(handle);
  return g;
}

export function drinkModel(id: DrinkId): THREE.Group {
  let g: THREE.Group;
  switch (id) {
    case "mr-brown":
      g = can("#4a2a18", "#d6a84a", "#b8bcc2");
      break;
    case "diet-coke":
      g = can("#c7cbd1", "#c8202a");
      break;
    case "freddo":
    case "freddo-sketo":
      g = clearCup({ liquid: "#3a1f12", foam: "#b98a5c", foamDepth: 0.025, ice: true, straw: id === "freddo" ? "#2b2b2b" : "#e8e4da" });
      break;
    case "frappe":
      g = clearCup({ liquid: "#5c3820", foam: "#d9b98f", foamDepth: 0.06, ice: true, straw: "#c8302a", h: 0.14 });
      break;
    case "strawberry-frappuccino":
      g = clearCup({ liquid: "#e88aa0", foam: "#c94a5e", foamDepth: 0.012, dome: "#fbf3ee", straw: "#2f8a52", h: 0.13 });
      break;
    case "latte":
      g = clearCup({ liquid: "#c9a27a", foam: "#f1e6d6", foamDepth: 0.022, h: 0.12 });
      break;
    case "cappuccino":
      g = cupAndSaucer({ cup: "#f4f1ea", top: "#e9dcc6", ring: "#a8784c" });
      break;
    case "matcha":
      g = cupAndSaucer({ cup: "#d8d2c4", top: "#8db86a", ring: "#c7dcae" });
      break;
    case "turkish":
      g = cupAndSaucer({ cup: "#f4f1ea", top: "#2a160c", r: 0.026, h: 0.04, band: "#b0322c" });
      break;
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

export function disposeDrink(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}
