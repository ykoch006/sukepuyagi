// furniture drawn from a few boxes each, in the café's chunky style. a piece
// is built centred on its footprint, its front facing +z (towards the room).
// any place with a floor grid can use these.

import * as THREE from "three";
import { size, type Piece, type Shelf } from "../../shared/furniture";

type Box = [w: number, h: number, d: number, x: number, y: number, z: number, color: string, glow?: boolean];

const WOOD = "#8a6440";
const DARK = "#4a3426";

// each piece: boxes in metres, with x and z relative to the footprint's centre
// a record sleeve's colour from its title, so the same record always looks the same
const SLEEVES = ["#c8553a", "#e0b040", "#3a6ab0", "#2a8a6a", "#8a4ac0", "#e8dcc8", "#1e1e24", "#d86a8a"];
const sleeve = (title: string) => SLEEVES[[...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % SLEEVES.length];

function parts(id: string, W: number, D: number, shelf?: Shelf): Box[] {
  const legs = (h: number, inset = 0.05, c = DARK): Box[] =>
    [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [0.05, h, 0.05, sx * (W / 2 - inset), h / 2, sz * (D / 2 - inset), c] as Box));
  switch (id) {
    case "bed":
      return [
        [W - 0.04, 0.28, D - 0.04, 0, 0.14, 0, DARK],
        [W - 0.1, 0.14, D - 0.12, 0, 0.35, 0.02, "#e8e0d0"],
        [W - 0.1, 0.16, D * 0.62, 0, 0.37, D * 0.17, "#5a6aa0"],
        [W * 0.7, 0.1, 0.3, 0, 0.47, -D / 2 + 0.26, "#f4eee2"],
        [W, 0.8, 0.08, 0, 0.4, -D / 2 + 0.04, WOOD],
      ];
    case "desk":
      return [[W - 0.04, 0.05, D - 0.1, 0, 0.72, 0, WOOD], ...legs(0.7), [0.36, 0.02, 0.26, 0.2, 0.755, 0, "#3a3e48"], [0.04, 0.14, 0.04, -0.4, 0.82, -0.12, "#d8c090", true]];
    case "chair":
      return [[0.4, 0.05, 0.4, 0, 0.45, 0, WOOD], ...legs(0.44, 0.12), [0.4, 0.42, 0.05, 0, 0.68, -0.18, WOOD]];
    case "table":
      return [[W - 0.1, 0.05, D - 0.14, 0, 0.36, 0, WOOD], ...legs(0.34, 0.1), [0.14, 0.08, 0.14, 0.15, 0.42, 0, "#e8e0d0"]];
    case "shelf": {
      const b: Box[] = [[W - 0.04, 1.6, 0.04, 0, 0.8, -D / 2 + 0.06, DARK]];
      for (let i = 0; i < 4; i++) b.push([W - 0.04, 0.04, D - 0.2, 0, 0.1 + i * 0.48, -0.08, WOOD]);
      b.push([0.04, 1.6, D - 0.2, -W / 2 + 0.04, 0.8, -0.08, WOOD], [0.04, 1.6, D - 0.2, W / 2 - 0.04, 0.8, -0.08, WOOD]);
      const cols = ["#a04030", "#3a6a5a", "#d0a040", "#4a4a80", "#8a5a8a", "#e0d0b0"];
      for (let row = 0; row < 3; row++)
        for (let k = 0; k < 7; k++) if ((row * 5 + k * 3) % 4) b.push([0.08, 0.3 + ((k * 7 + row) % 3) * 0.04, 0.22, -W / 2 + 0.14 + k * 0.15, 0.28 + row * 0.48, -0.08, cols[(k + row * 2) % cols.length]]);
      return b;
    }
    case "lamp":
      return [[0.24, 0.04, 0.24, 0, 0.02, 0, DARK], [0.04, 1.3, 0.04, 0, 0.67, 0, DARK], [0.3, 0.24, 0.3, 0, 1.4, 0, "#f0c888", true]];
    case "plant":
      return [[0.3, 0.3, 0.3, 0, 0.15, 0, "#a05a3a"], [0.36, 0.3, 0.36, 0, 0.5, 0, "#3a6a3a"], [0.24, 0.3, 0.24, 0.04, 0.78, -0.02, "#4a8048"], [0.12, 0.2, 0.12, -0.05, 0.98, 0.03, "#5a9050"]];
    case "rug":
      return [[W - 0.1, 0.012, D - 0.1, 0, 0.006, 0, "#e8d8b8"], [W - 0.3, 0.014, D - 0.3, 0, 0.008, 0, "#28305a"], [0.2, 0.016, 0.2, 0, 0.009, 0, "#c85a3a"]];
    case "sofa":
    case "armchair":
      return [
        [W - 0.04, 0.38, D - 0.08, 0, 0.19, 0.02, "#6a2a3a"],
        [W - 0.04, 0.5, 0.16, 0, 0.55, -D / 2 + 0.1, "#6a2a3a"],
        [0.14, 0.26, D - 0.1, -W / 2 + 0.09, 0.5, 0.02, "#5a2230"],
        [0.14, 0.26, D - 0.1, W / 2 - 0.09, 0.5, 0.02, "#5a2230"],
        [W - 0.34, 0.08, D - 0.3, 0, 0.42, 0.06, "#7a3446"],
      ];
    case "crate": {
      const b: Box[] = [[W - 0.12, 0.42, D - 0.12, 0, 0.21, 0, WOOD], [W - 0.18, 0.04, D - 0.18, 0, 0.42, 0, DARK]];
      const cols = ["#d84a3a", "#3a8ad0", "#e8c040", "#2a2a2a", "#8a4ac0", "#f0e8d8"];
      for (let k = 0; k < 6; k++) b.push([W - 0.2, 0.3, 0.02, 0, 0.55 - (k % 2) * 0.02, -D / 2 + 0.14 + k * 0.06, cols[k]]);
      return b;
    }
    case "turntable":
      return [[W - 0.1, 0.5, D - 0.16, 0, 0.25, 0, DARK], [0.42, 0.06, 0.36, 0, 0.53, 0, "#3a2a20"], [0.3, 0.012, 0.3, -0.03, 0.565, 0, "#141414"], [0.06, 0.014, 0.06, -0.03, 0.575, 0, "#d84a3a"], [0.02, 0.03, 0.2, 0.15, 0.58, 0.02, "#c8c8c8"]];
    case "neon":
      return [
        [W - 0.2, 0.36, D - 0.3, 0, 0.18, 0, DARK],
        [W - 0.3, 0.04, 0.04, 0, 0.72, -0.1, "#ff5aa0", true],
        [W - 0.3, 0.04, 0.04, 0, 1.1, -0.1, "#ff5aa0", true],
        [0.04, 0.42, 0.04, -W / 2 + 0.17, 0.91, -0.1, "#ff5aa0", true],
        [0.04, 0.42, 0.04, W / 2 - 0.17, 0.91, -0.1, "#ff5aa0", true],
        [0.24, 0.04, 0.04, 0, 0.91, -0.1, "#6ae0ff", true],
        [0.04, 0.34, 0.04, 0, 0.55, -0.1, DARK],
      ];
    case "tapes": {
      // a narrow shelf of cassettes, spines out, in their cover colours
      const b: Box[] = [[W - 0.08, 1.2, 0.04, 0, 0.6, -D / 2 + 0.08, DARK], [0.04, 1.2, 0.3, -W / 2 + 0.06, 0.6, -D / 2 + 0.24, WOOD], [0.04, 1.2, 0.3, W / 2 - 0.06, 0.6, -D / 2 + 0.24, WOOD]];
      for (let i = 0; i < 4; i++) b.push([W - 0.12, 0.03, 0.3, 0, 0.04 + i * 0.38, -D / 2 + 0.24, WOOD]);
      (shelf?.tapes ?? []).forEach((t, k) => b.push([0.07, 0.11, 0.17, -W / 2 + 0.14 + (k % 4) * 0.105, 0.115 + Math.floor(k / 4) * 0.38, -D / 2 + 0.24, t.color]));
      return b;
    }
    case "records": {
      // a low cabinet with sleeves standing on it and hung on the wall above
      const b: Box[] = [[W - 0.06, 0.5, D - 0.2, 0, 0.25, -0.06, DARK], [W - 0.02, 0.03, D - 0.16, 0, 0.515, -0.06, WOOD], [W - 0.1, 0.03, 0.06, 0, 0.56, 0.12, WOOD]];
      const rs = shelf?.records ?? [];
      for (let k = 0; k < Math.min(rs.length, 9); k++) {
        const c = sleeve(rs[k].title);
        if (k < 3) b.push([0.3, 0.3, 0.02, -W / 2 + 0.24 + k * 0.36, 0.69, 0.1, c], [0.12, 0.12, 0.022, -W / 2 + 0.24 + k * 0.36, 0.69, 0.1, "#141414"]);
        else b.push([0.3, 0.3, 0.02, -W / 2 + 0.24 + ((k - 3) % 3) * 0.36, 1.12 + Math.floor((k - 3) / 3) * 0.38, -D / 2 + 0.02, c]);
      }
      return b;
    }
    default:
      return [[W - 0.1, 0.4, D - 0.1, 0, 0.2, 0, WOOD]];
  }
}

const LIGHT: Record<string, { color: string; at: number }> = {
  lamp: { color: "#ffc078", at: 1.35 },
  neon: { color: "#ff5aa0", at: 0.95 },
  desk: { color: "#ffd8a0", at: 0.95 },
};

/** @param light whether this one may add a real light (the room keeps a few) */
export function buildPiece(piece: Piece, cell: number, light: boolean, shelf?: Shelf) {
  const s = size(piece, 0);
  const W = s.w * cell;
  const D = s.d * cell;
  const g = new THREE.Group();
  const mats = new Map<string, THREE.MeshLambertMaterial>();
  const matFor = (color: string, glow = false) => {
    const k = color + glow;
    let m = mats.get(k);
    if (!m) mats.set(k, (m = new THREE.MeshLambertMaterial({ color, emissive: glow ? new THREE.Color(color) : new THREE.Color(0), emissiveIntensity: glow ? 0.9 : 0 })));
    return m;
  };
  for (const [w, h, d, x, y, z, color, glow] of parts(piece.id, W, D, shelf)) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matFor(color, glow));
    m.position.set(x, y, z);
    m.castShadow = !piece.flat && !glow;
    m.receiveShadow = true;
    g.add(m);
  }
  const l = LIGHT[piece.id];
  if (light && l) {
    const p = new THREE.PointLight(l.color, piece.id === "desk" ? 0.6 : 1.6, 2.6, 1.8);
    p.position.set(0, l.at, 0);
    g.add(p);
  }
  return g;
}

// where you can sit on a piece: spots on its own footprint (metres from its
// centre), facing its front. y is the seat height
const SITS: Record<string, (W: number, D: number) => { x: number; z: number; y: number }[]> = {
  chair: () => [{ x: 0, z: 0.02, y: 0.47 }],
  armchair: () => [{ x: 0, z: 0.06, y: 0.44 }],
  sofa: (W) => [-W / 3, 0, W / 3].map((x) => ({ x, z: 0.06, y: 0.44 })),
  bed: (_W, D) => [{ x: 0, z: D / 2 - 0.3, y: 0.44 }],
};
export function sitsOf(piece: Piece, cell: number) {
  const s = size(piece, 0);
  return SITS[piece.id]?.(s.w * cell, s.d * cell) ?? [];
}
