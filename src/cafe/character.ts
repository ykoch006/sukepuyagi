import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeChildren } from "./batch";

// the /drive character: big smooth head with a painted pixel face, gumdrop coat,
// stubby arms, layered wolf-cut hair. about 1.1 m tall, faces +z, base at y = 0.
// colours are now an appearance so the same build serves every patron.

export const HAIR_STYLES = ["wolf", "bob", "long", "bun", "buzz", "curtain", "ponytail", "twintails", "spiky"] as const;
export const FACES = ["calm", "smile", "sleepy", "bright", "wink", "grumpy", "cat"] as const;
export const OUTFITS = ["coat", "hoodie", "sweater", "haori", "cardigan", "puffer", "fur-hood", "trench"] as const;
export const GLASSES = ["none", "round", "square", "shades"] as const;
export const HATS = ["none", "beanie", "cap", "bucket", "beret", "headband", "flower"] as const;

// special pieces, bought with aura. each takes a slot and replaces what's
// normally worn there (a hat, glasses, a scarf, the outfit)
export const SPECIALS = {
  blindfold: { name: "blindfold", slots: ["eyes"] },
  "hunting-hat": { name: "hunting hat", slots: ["head"] },
  ushanka: { name: "ushanka", slots: ["head"] },
  // the whole uniform: collar and body, so it never stacks with the suit
  "high-collar": { name: "high collar", slots: ["neck", "body"] },
  suit: { name: "suit and tie", slots: ["body"] },
  "cat-ears": { name: "cat ears", slots: ["ears"] },
} as const;
export type SpecialId = keyof typeof SPECIALS;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type Face = (typeof FACES)[number];
export type Outfit = (typeof OUTFITS)[number];
export type Glasses = (typeof GLASSES)[number];
export type Hat = (typeof HATS)[number];

// colours plus a handful of modular parts. everything past the first three is
// optional, so older looks (and the placeholder regulars) still build.
export type Appearance = {
  skin: string;
  hair: string;
  // main colour of whatever they're wearing
  coat: string;
  bag?: string;
  hairStyle?: HairStyle;
  face?: Face;
  outfit?: Outfit;
  // trims, hat, scarf, headphone cups
  accent?: string;
  glasses?: Glasses;
  hat?: Hat;
  headphones?: boolean;
  scarf?: boolean;
  earrings?: boolean;
  freckles?: boolean;
  specials?: SpecialId[];
  // your laptop, as others see it across the room: lid colour and a sticker
  laptop?: string;
  sticker?: Sticker;
  // what you're drinking, from the counter's menu (not part of the figure itself)
  drink?: string;
  // what's in your hands: the camcorder (not part of the figure itself, and not kept)
  held?: "camcorder";
  // how often they come in: "regular" and so on (see regular.ts)
  title?: string;
};

export const STICKERS = ["none", "star", "heart", "moon", "flower", "cat"] as const;
export type Sticker = (typeof STICKERS)[number];

export const DEFAULT_LOOK: Appearance = {
  skin: "#ecd2be",
  hair: "#0c0c11",
  coat: "#1c2130",
  bag: "#2a2c33",
  hairStyle: "wolf",
  face: "calm",
  outfit: "coat",
  accent: "#b8452e",
  glasses: "none",
  hat: "none",
  headphones: false,
  scarf: false,
};

function smooth(color: string, side: THREE.Side = THREE.FrontSide) {
  return new THREE.MeshLambertMaterial({ color, side });
}

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function shade(hex: string, k: number) {
  return "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();
}

// pixel-art face painted straight onto the head.
// equirectangular: front of the head (+z) sits at u = 0.25, the equator at v = 0.5
function faceTexture(look: Appearance) {
  const style = look.hairStyle ?? "wolf";
  const face = look.face ?? "calm";
  const W = 64;
  const H = 32;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const px = (x: number, y: number, color: string, w = 1, h = 1) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  px(0, 0, look.hair, W, H);
  const cx = 16;
  px(cx - 8, 12, look.skin, 17, 14);
  px(cx - 7, 26, look.skin, 15, 2);
  px(cx - 5, 28, look.skin, 11, 2);
  // bangs. curtain: parted in the middle, sweeping longer toward the temples, choppy ends
  const curtain = [7, 7, 6, 5, 5, 4, 3, 2, 0, 2, 3, 4, 5, 5, 6, 7, 7];
  const chop = [0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0];
  for (let x = cx - 8; x <= cx + 8; x++) {
    const i = x - (cx - 8);
    const h =
      style === "bob" ? 4 + (i % 3 === 1 ? 1 : 0) // blunt fringe
      : style === "buzz" ? 1
      : style === "bun" || style === "ponytail" ? Math.max(0, curtain[i] - 3) + chop[i] // swept back, a few strands
      : style === "spiky" ? Math.max(0, curtain[i] - 2) + chop[i]
      : curtain[i] + chop[i];
    px(x, 12, look.hair, 1, h);
  }
  const ink = "#1b1317";
  const blush = "#e8a49b";
  const mouth = "#a05a57";
  if (face === "smile") {
    // closed happy arcs
    for (const s of [-1, 1]) {
      const ex = s < 0 ? cx - 5 : cx + 4;
      px(ex - 1, 18, ink);
      px(ex, 17, ink, 2, 1);
      px(ex + 2, 18, ink);
    }
    px(cx - 1, 23, mouth, 3, 1);
    px(cx - 2, 22, mouth);
    px(cx + 2, 22, mouth);
  } else if (face === "sleepy") {
    px(cx - 6, 19, ink, 4, 1);
    px(cx + 3, 19, ink, 4, 1);
    px(cx - 6, 20, ink);
    px(cx + 6, 20, ink);
    px(cx, 23, mouth, 2, 1);
  } else if (face === "bright") {
    // round eyes with a catchlight
    for (const ex of [cx - 5, cx + 4]) {
      px(ex - 1, 17, ink, 3, 3);
      px(ex - 1, 17, "#f4f0ea");
    }
    px(cx, 23, mouth, 1, 1);
  } else if (face === "wink") {
    // one happy arc, one open eye
    px(cx - 6, 18, ink);
    px(cx - 5, 17, ink, 2, 1);
    px(cx - 3, 18, ink);
    px(cx + 3, 17, ink, 3, 3);
    px(cx + 3, 17, "#f4f0ea");
    px(cx - 1, 23, mouth, 3, 1);
    px(cx + 2, 22, mouth);
  } else if (face === "grumpy") {
    // brows pulled in, flat eyes, a little frown
    px(cx - 7, 16, ink, 2, 1);
    px(cx - 5, 17, ink, 2, 1);
    px(cx + 3, 17, ink, 2, 1);
    px(cx + 5, 16, ink, 2, 1);
    px(cx - 6, 19, ink, 4, 1);
    px(cx + 3, 19, ink, 4, 1);
    px(cx - 1, 23, mouth, 3, 1);
    px(cx - 2, 24, mouth);
    px(cx + 2, 24, mouth);
  } else if (face === "cat") {
    // calm eyes over a little w mouth
    px(cx - 6, 18, ink, 4, 1);
    px(cx + 3, 18, ink, 4, 1);
    px(cx - 5, 19, ink, 2, 1);
    px(cx + 4, 19, ink, 2, 1);
    px(cx - 2, 22, mouth);
    px(cx - 1, 23, mouth);
    px(cx, 22, mouth);
    px(cx + 1, 23, mouth);
    px(cx + 2, 22, mouth);
  } else {
    px(cx - 6, 18, ink, 4, 1);
    px(cx - 7, 17, ink);
    px(cx + 3, 18, ink, 4, 1);
    px(cx + 7, 17, ink);
    px(cx - 5, 19, ink, 2, 1);
    px(cx + 4, 19, ink, 2, 1);
    px(cx, 23, mouth, 1, 1);
  }
  px(cx - 7, 21, blush, 2, 1);
  px(cx + 6, 21, blush, 2, 1);
  // a few light freckles over the nose and cheeks
  if (look.freckles) for (const [x, y] of [[-6, 20], [-4, 21], [5, 20], [3, 21]]) px(cx + x, y, shade(look.skin, 0.8));
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// a body painted with tailoring instead of built from add-on parts, so the
// details can't clip into anything. the lathe starts at phi = pi, which puts
// the front (+z) at u = 0.5; v runs up the profile one point per step.
type Paint = { poly: (pts: [number, number][], color: string) => void };
function bodyTexture(profile: THREE.Vector2[], base: string, paint: (p: Paint) => void) {
  const W = 96;
  const H = 48;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const n = profile.length;
  const at = (y: number) => {
    for (let j = 1; j < n - 1; j++) {
      const a = profile[j];
      const b = profile[j + 1];
      if (y >= a.y && y <= b.y) {
        const t = (y - a.y) / (b.y - a.y || 1);
        return { v: (j + t) / (n - 1), r: a.x + (b.x - a.x) * t };
      }
    }
    return { v: 1, r: 0.02 };
  };
  // s: metres across the front (+ toward +x), y: height on the body
  const to = (s: number, y: number) => {
    const { v, r } = at(y);
    return [W * (0.5 + s / (2 * Math.PI * Math.max(r, 0.02))), (1 - v) * H] as const;
  };
  paint({
    poly: (pts, color) => {
      g.fillStyle = color;
      g.beginPath();
      pts.forEach(([s, y], i) => {
        const [x, yy] = to(s, y);
        if (i) g.lineTo(x, yy);
        else g.moveTo(x, yy);
      });
      g.closePath();
      g.fill();
    },
  });
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// small repeating noise, for fur and felt
function noiseTexture(base: string, spread: number, seed: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d")!;
  const col = new THREE.Color(base);
  let s = seed;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      s = (s * 9301 + 49297) % 233280;
      const k = 1 + (s / 233280 - 0.5) * spread;
      g.fillStyle = "#" + col.clone().multiplyScalar(k).getHexString();
      g.fillRect(x, y, 1, 1);
    }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// the head is a sphere of this radius, squashed a little; the face texture is
// 64 x 32 texels wrapped round it (three's sphere uv: u = phi / 2pi, v = 1 - theta / pi)
const HEAD_R = 0.29;
const HEAD_SCALE = new THREE.Vector3(1, 0.94, 0.96);
// where texel (px, py) of the face lands on the head, in head space, lifted off the skin
function onHead(px: number, py: number, lift = 0) {
  const phi = (px / 64) * Math.PI * 2;
  const theta = (py / 32) * Math.PI;
  const r = HEAD_R + lift;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta) * r, Math.cos(theta) * r, Math.sin(phi) * Math.sin(theta) * r).multiply(HEAD_SCALE);
}
// the painted eyes: left spans texels 10-13, right 19-22, on rows 17-19
const EYE_L = { x: 12, y: 18.5 };
const EYE_R = { x: 21, y: 18.5 };

// where the head sits on the body; poses move it relative to this
export const HEAD_Y = 0.8;

export type Figure = {
  root: THREE.Group;
  body: THREE.Group;
  arms: THREE.Group[];
  head: THREE.Group;
  hair: THREE.Group;
};

export function buildFigure(given: Appearance = DEFAULT_LOOK): Figure {
  const look: Appearance = { ...DEFAULT_LOOK, bag: undefined, ...given };
  const specials = new Set(look.specials ?? []);
  const uniform = specials.has("high-collar");
  const suit = specials.has("suit");
  const specialHat = specials.has("hunting-hat") || specials.has("ushanka");
  // the uniform comes in its own dark navy
  if (uniform) look.coat = "#1a1e2c";
  const accent = smooth(look.accent!);
  const coatShade = smooth(shade(look.coat, 0.72));
  const frameMat = smooth("#1c1d22");
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // a slim coat: narrow hem, gently fitted waist, sloping shoulders
  const profile = [
    [0, 0],
    [0.17, 0],
    [0.185, 0.04],
    [0.17, 0.2],
    [0.145, 0.34],
    [0.13, 0.44],
    [0.085, 0.53],
    [0, 0.57],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const gold = "#c9a441";
  const hooded = look.outfit === "hoodie" || look.outfit === "fur-hood";
  const tailored =
    suit ?
      bodyTexture(profile, look.coat, ({ poly }) => {
        const lapel = shade(look.coat, 0.7);
        // shirt in the V, lapels either side, tie, buttons, a pocket square
        poly([[-0.058, 0.57], [0.058, 0.57], [0, 0.36]], "#e8e6e0");
        for (const k of [-1, 1]) {
          poly([[0.056 * k, 0.57], [0.078 * k, 0.56], [0.1 * k, 0.48], [0.074 * k, 0.468], [0.006 * k, 0.34], [0, 0.358]], lapel);
          poly([[0.074 * k, 0.468], [0.1 * k, 0.48], [0.092 * k, 0.458]], shade(look.coat, 0.5));
        }
        poly([[-0.013, 0.552], [0.013, 0.552], [0.009, 0.522], [-0.009, 0.522]], shade(look.accent!, 0.8));
        poly([[-0.008, 0.522], [0.008, 0.522], [0.016, 0.405], [0, 0.375], [-0.016, 0.405]], look.accent!);
        for (const y of [0.31, 0.25]) poly([[-0.007, y + 0.007], [0.007, y + 0.007], [0.007, y - 0.007], [-0.007, y - 0.007]], shade(look.coat, 0.45));
        poly([[0.0, 0.22], [0.004, 0.22], [0.03, 0.0], [-0.03, 0.0], [-0.004, 0.22]], shade(look.coat, 0.55));
        poly([[-0.1, 0.45], [-0.07, 0.45], [-0.075, 0.475], [-0.095, 0.47]], "#e8e6e0");
      })
    : uniform ?
      bodyTexture(profile, look.coat, ({ poly }) => {
        // a closed front: one seam down the middle, gold buttons
        poly([[-0.004, 0.5], [0.004, 0.5], [0.004, 0.0], [-0.004, 0.0]], "#0c0e16");
        for (const y of [0.4, 0.3, 0.2]) poly([[-0.012, y + 0.011], [0.012, y + 0.011], [0.012, y - 0.011], [-0.012, y - 0.011]], gold);
      })
    : hooded ?
      bodyTexture(profile, look.coat, ({ poly }) => {
        const rib = shade(look.coat, 0.74);
        const seam = shade(look.coat, 0.48);
        // ribbed hem, all the way round
        poly([[-0.7, 0], [0.7, 0], [0.7, 0.045], [-0.7, 0.045]], rib);
        for (let x = -0.6; x <= 0.6; x += 0.028) poly([[x, 0], [x + 0.006, 0], [x + 0.006, 0.045], [x, 0.045]], seam);
        // kangaroo pocket, with slanted hand openings
        poly([[-0.062, 0.265], [0.062, 0.265], [0.094, 0.12], [0.094, 0.06], [-0.094, 0.06], [-0.094, 0.12]], shade(look.coat, 0.8));
        poly([[-0.062, 0.265], [0.062, 0.265], [0.062, 0.258], [-0.062, 0.258]], seam);
        for (const k of [-1, 1]) poly([[0.062 * k, 0.265], [0.07 * k, 0.265], [0.101 * k, 0.12], [0.094 * k, 0.12]], seam);
        poly([[-0.094, 0.064], [0.094, 0.064], [0.094, 0.058], [-0.094, 0.058]], seam);
      })
    : look.outfit === "cardigan" ?
      bodyTexture(profile, look.coat, ({ poly }) => {
        // a v-neck cardigan over a shirt: ribbed edges round the V and down the
        // buttoned front, a ribbed hem, two patch pockets. (paint stays below
        // y = .5: above it the body narrows to the neck and anything drawn wraps round)
        const rib = shade(look.coat, 0.75);
        const seam = shade(look.coat, 0.55);
        poly([[-0.7, 0], [0.7, 0], [0.7, 0.045], [-0.7, 0.045]], rib);
        poly([[-0.05, 0.5], [0.05, 0.5], [0, 0.29]], "#e8e6e0");
        for (const k of [-1, 1]) poly([[0.05 * k, 0.5], [0.066 * k, 0.5], [0.01 * k, 0.272], [0, 0.29]], rib);
        poly([[-0.01, 0.275], [0.01, 0.275], [0.01, 0.045], [-0.01, 0.045]], rib);
        poly([[-0.0015, 0.275], [0.0015, 0.275], [0.0015, 0.045], [-0.0015, 0.045]], seam);
        for (const y of [0.235, 0.17, 0.105]) poly([[-0.006, y + 0.007], [0.006, y + 0.007], [0.006, y - 0.007], [-0.006, y - 0.007]], shade(look.coat, 0.4));
        for (const k of [-1, 1]) {
          poly([[0.04 * k, 0.17], [0.105 * k, 0.17], [0.105 * k, 0.085], [0.04 * k, 0.085]], shade(look.coat, 0.88));
          poly([[0.04 * k, 0.17], [0.105 * k, 0.17], [0.105 * k, 0.16], [0.04 * k, 0.16]], rib);
        }
      })
    : look.outfit === "trench" ?
      bodyTexture(profile, look.coat, ({ poly }) => {
        // a double-breasted trench: lapels round a dark V, two rows of buttons,
        // the front overlap running to the hem, a back vent seam. the belt is solid.
        const lapel = shade(look.coat, 0.86);
        const seam = shade(look.coat, 0.6);
        const button = shade(look.coat, 0.42);
        poly([[-0.05, 0.5], [0.05, 0.5], [0, 0.35]], "#2a2626");
        for (const k of [-1, 1]) {
          poly([[0.05 * k, 0.5], [0.09 * k, 0.49], [0.07 * k, 0.41], [0.085 * k, 0.39], [0.012 * k, 0.33], [0, 0.35]], lapel);
          poly([[0.07 * k, 0.41], [0.085 * k, 0.39], [0.074 * k, 0.4]], seam);
        }
        for (const x of [-0.04, 0.04]) for (const y of [0.3, 0.255, 0.155]) poly([[x - 0.007, y + 0.007], [x + 0.007, y + 0.007], [x + 0.007, y - 0.007], [x - 0.007, y - 0.007]], button);
        poly([[0.012, 0.33], [0.018, 0.33], [0.03, 0.0], [0.024, 0.0]], seam);
        for (const k of [-1, 1]) poly([[0.075 * k, 0.15], [0.1 * k, 0.15], [0.1 * k, 0.09], [0.075 * k, 0.09]], seam);
        poly([[Math.PI * 0.165 - 0.003, 0.14], [Math.PI * 0.165 + 0.003, 0.14], [Math.PI * 0.165 + 0.003, 0], [Math.PI * 0.165 - 0.003, 0]], seam);
      })
    : null;
  body.add(mesh(new THREE.LatheGeometry(profile, 32, Math.PI), tailored ? new THREE.MeshLambertMaterial({ map: tailored }) : smooth(look.coat)));

  if (look.bag) {
    // a soft messenger bag on the left hip; its strap runs across the chest,
    // over the right shoulder and down the back, lying on the coat
    const leather = smooth(look.bag);
    const flapMat = smooth(shade(look.bag, 0.82));
    const bag = new THREE.Group();
    bag.position.set(-0.2, 0.2, -0.015);
    bag.rotation.set(0, 0.12, 0.06);
    bag.add(mesh(new RoundedBoxGeometry(0.055, 0.115, 0.16, 2, 0.018), leather));
    // the flap: over the top and two thirds down the outside
    bag.add(mesh(new RoundedBoxGeometry(0.062, 0.016, 0.166, 2, 0.007), flapMat, 0, 0.052, 0));
    bag.add(mesh(new RoundedBoxGeometry(0.014, 0.08, 0.166, 2, 0.006), flapMat, -0.027, 0.018, 0));
    // a buckle and its little strap
    bag.add(mesh(new THREE.BoxGeometry(0.006, 0.05, 0.016), smooth(shade(look.bag, 0.6)), -0.035, 0.0, 0));
    bag.add(mesh(new THREE.BoxGeometry(0.008, 0.016, 0.026), smooth("#b9a47c"), -0.036, -0.012, 0));
    body.add(bag);

    // the coat's radius at a height, from its profile, so the strap can lie on it
    const radiusAt = (y: number) => {
      for (let i = 1; i < profile.length; i++) {
        const a = profile[i - 1];
        const b = profile[i];
        if (y <= b.y) return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-6, b.y - a.y);
      }
      return profile[profile.length - 1].x;
    };
    // round the body from the bag (left side) to the right shoulder, front and back
    const strapPath = (from: number, to: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const y = THREE.MathUtils.lerp(0.25, 0.5, t);
        const angle = THREE.MathUtils.lerp(from, to, t);
        const r = radiusAt(y) + 0.011;
        pts.push(new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r));
      }
      return pts;
    };
    // over the top of the shoulder, joining the two
    const front = strapPath(-1.45, 0.75);
    // the back half goes the other way round, behind, to the same shoulder
    const back = strapPath(-1.75, -(2 * Math.PI - 2.39));
    const over = [front[front.length - 1], new THREE.Vector3(0.075, 0.535, 0.0), back[back.length - 1]];
    for (const pts of [front, back, over]) {
      const curve = new THREE.CatmullRomCurve3(pts);
      body.add(mesh(new THREE.TubeGeometry(curve, pts.length * 3, 0.0085, 4, false), leather));
    }
  }

  const arms: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.12 * side, 0.43, 0);
    // a puffer's sleeves are fatter
    const sleeve = look.coat;
    const puffy = look.outfit === "puffer" && !suit && !uniform;
    shoulder.add(mesh(new THREE.CapsuleGeometry(puffy ? 0.046 : 0.038, 0.13, 4, 8), smooth(sleeve), 0, -0.09, 0));
    if ((hooded || look.outfit === "cardigan" || look.outfit === "trench") && !suit && !uniform) {
      // ribbed cuff gathered at the wrist
      shoulder.add(mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.035, 10), coatShade, 0, -0.175, 0));
    }
    shoulder.rotation.z = 0.25 * side;
    body.add(shoulder);
    arms.push(shoulder);
  }

  // a thin stick between two points on the body, for trims and laces
  const stick = (a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, mat: THREE.Material) => {
    const m = mesh(new THREE.BoxGeometry(w, a.distanceTo(b), d), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    body.add(m);
    return m;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  if (suit || uniform) {
    // tailored: painted on the body, nothing added
  } else if (hooded) {
    // the hood: a soft roll round the neck, open at the front, falling into a
    // bunched hood down the back. drawstrings hang from the front ends.
    // (the pocket, hem rib and seams are painted on the body)
    const hoodMat = smooth(look.coat);
    const roll = mesh(new THREE.TorusGeometry(0.14, 0.036, 6, 20, Math.PI * 2 - 0.9).rotateX(Math.PI / 2).rotateY(-(Math.PI / 2 + 0.45)), hoodMat, 0, 0.515, -0.005);
    roll.scale.set(1, 1, 0.95);
    body.add(roll);
    const hood = mesh(new THREE.SphereGeometry(0.16, 14, 10), hoodMat, 0, 0.44, -0.19);
    hood.scale.set(1.05, 0.85, 0.55);
    hood.rotation.x = 0.15;
    body.add(hood);
    // the hood's opening, a darker hollow facing up and back
    const inside = mesh(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), smooth(shade(look.coat, 0.45)), 0, 0.5, -0.22);
    inside.scale.set(1, 0.35, 0.6);
    inside.rotation.x = -0.5;
    body.add(inside);
    const cord = smooth("#e8e6e0");
    for (const s of [-1, 1]) {
      stick(V(0.045 * s, 0.505, 0.128), V(0.05 * s, 0.385, 0.152), 0.007, 0.007, cord);
      stick(V(0.05 * s, 0.39, 0.152), V(0.051 * s, 0.36, 0.156), 0.012, 0.012, accent);
    }
    if (look.outfit === "fur-hood") {
      // a thick lumpy fur ruff along the roll and round the hood's opening
      const fur = new THREE.MeshLambertMaterial({ map: noiseTexture("#d8c7a8", 0.35, 7) });
      const fluff = (geo: THREE.BufferGeometry, seed: number) => {
        const p = geo.getAttribute("position");
        let k = seed;
        for (let i = 0; i < p.count; i++) {
          k = (k * 9301 + 49297) % 233280;
          const f = 1 + (k / 233280 - 0.5) * 0.12;
          p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
        }
        geo.computeVertexNormals();
        return geo;
      };
      const ruff = mesh(fluff(new THREE.TorusGeometry(0.15, 0.05, 7, 22, Math.PI * 2 - 0.9).rotateX(Math.PI / 2).rotateY(-(Math.PI / 2 + 0.45)), 3), fur, 0, 0.53, -0.01);
      ruff.scale.set(1, 1, 0.95);
      body.add(ruff);
      const rim = mesh(fluff(new THREE.TorusGeometry(0.105, 0.035, 6, 16), 5), fur, 0, 0.52, -0.23);
      rim.scale.set(1, 1, 0.6);
      rim.rotation.x = -Math.PI / 2 - 0.5;
      body.add(rim);
    }
  } else if (look.outfit === "sweater") {
    // rolled collar and a ribbed hem
    body.add(mesh(new THREE.TorusGeometry(0.075, 0.03, 6, 14).rotateX(Math.PI / 2), coatShade, 0, 0.545, 0));
    body.add(mesh(new THREE.CylinderGeometry(0.188, 0.19, 0.05, 20, 1, true), coatShade, 0, 0.025, 0));
    for (let i = 0; i < 3; i++) body.add(mesh(new THREE.CylinderGeometry(0.17 - i * 0.004, 0.172 - i * 0.004, 0.012, 20, 1, true), accent, 0, 0.12 + i * 0.03, 0));
  } else if (look.outfit === "haori") {
    // crossed collar lapels down the front, and a sash at the waist
    stick(V(-0.07, 0.53, 0.06), V(0.02, 0.3, 0.155), 0.035, 0.012, accent);
    stick(V(0.07, 0.53, 0.06), V(-0.02, 0.3, 0.155), 0.035, 0.012, accent);
    body.add(mesh(new THREE.CylinderGeometry(0.158, 0.162, 0.07, 20, 1, true), accent, 0, 0.27, 0));
  } else if (look.outfit === "puffer") {
    // quilted: soft rolls round the body following its profile, a puffy collar
    const quilt = smooth(shade(look.coat, 1.12));
    for (const [y, r] of [[0.05, 0.181], [0.13, 0.181], [0.21, 0.169], [0.29, 0.156], [0.37, 0.141], [0.44, 0.124]]) {
      body.add(mesh(new THREE.TorusGeometry(r, 0.014, 6, 28).rotateX(Math.PI / 2), quilt, 0, y, 0));
    }
    body.add(mesh(new THREE.TorusGeometry(0.085, 0.034, 6, 16).rotateX(Math.PI / 2), quilt, 0, 0.53, 0));
  } else if (look.outfit === "cardigan") {
    // painted on the body
  } else if (look.outfit === "trench") {
    // a belt round the waist with a square buckle, its loose end hanging; a
    // turned-up collar standing either side of the neck
    const strap = smooth(shade(look.coat, 0.78));
    body.add(mesh(new THREE.TorusGeometry(0.172, 0.014, 4, 28).rotateX(Math.PI / 2), strap, 0, 0.215, 0));
    body.add(mesh(new THREE.TorusGeometry(0.02, 0.005, 4, 4).rotateZ(Math.PI / 4), smooth("#3a3026"), 0.03, 0.215, 0.176));
    stick(V(0.05, 0.215, 0.172), V(0.07, 0.14, 0.17), 0.026, 0.008, strap);
    for (const s of [-1, 1]) {
      const collar = mesh(new THREE.BoxGeometry(0.075, 0.06, 0.012), smooth(shade(look.coat, 0.92)), 0.07 * s, 0.53, 0.06);
      collar.rotation.set(-0.35, 0.75 * s, 0.25 * s);
      body.add(collar);
    }
  } else {
    // a plain coat: two buttons
    for (const y of [0.25, 0.36]) body.add(mesh(new THREE.SphereGeometry(0.012, 6, 4), coatShade, 0, y, 0.165 - (y - 0.25) * 0.15));
  }

  if (uniform) {
    // a tall stiff collar shaped round the chin and up over the mouth, closed at
    // the front with a seam and a gold swirl button. the profile keeps clear of
    // the head at every height.
    const collarProfile = [
      [0.142, 0.4],
      [0.152, 0.47],
      [0.19, 0.55],
      [0.245, 0.62],
      [0.279, 0.68],
      [0.286, 0.7],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    body.add(mesh(new THREE.LatheGeometry(collarProfile, 28), smooth("#161a26", THREE.DoubleSide)));
    body.add(mesh(new THREE.TorusGeometry(0.286, 0.009, 4, 28).rotateX(Math.PI / 2), smooth("#0c0e16"), 0, 0.7, 0));
    stick(V(0, 0.4, 0.143), V(0, 0.55, 0.191), 0.006, 0.006, smooth("#0c0e16"));
    stick(V(0, 0.55, 0.191), V(0, 0.7, 0.287), 0.006, 0.006, smooth("#0c0e16"));
    const button = new THREE.Group();
    button.position.set(0, 0.52, 0.18);
    button.rotation.x = -0.45;
    button.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 12).rotateX(Math.PI / 2), smooth(gold)));
    button.add(mesh(new THREE.TorusGeometry(0.013, 0.004, 4, 10, Math.PI * 1.5), smooth(shade(gold, 0.6)), 0, 0, 0.007));
    body.add(button);
  } else if (look.scarf) {
    body.add(mesh(new THREE.TorusGeometry(0.085, 0.045, 6, 14).rotateX(Math.PI / 2), accent, 0, 0.53, 0.005));
    const tail = mesh(new THREE.BoxGeometry(0.07, 0.2, 0.03), accent, 0.06, 0.43, 0.115);
    tail.rotation.set(-0.25, 0, 0.12);
    body.add(tail);
  }

  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  const skull = mesh(new THREE.SphereGeometry(HEAD_R, 28, 20), new THREE.MeshLambertMaterial({ map: faceTexture(look) }));
  skull.scale.copy(HEAD_SCALE);
  head.add(skull);
  const headStick = (a: THREE.Vector3, b: THREE.Vector3, w: number, mat: THREE.Material) => {
    const m = mesh(new THREE.BoxGeometry(w, a.distanceTo(b), w), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    head.add(m);
  };
  if (specials.has("blindfold")) {
    // a black band wrapped over the eyes, tails knotted at the back
    const theta = (EYE_L.y / 32) * Math.PI;
    const ring = HEAD_R * Math.sin(theta) + 0.014;
    const band = mesh(new THREE.CylinderGeometry(ring, ring + 0.004, 0.095, 28, 1, true), smooth("#141418", THREE.DoubleSide), 0, onHead(EYE_L.x, EYE_L.y).y + 0.004, 0);
    band.scale.z = HEAD_SCALE.z;
    head.add(band);
    for (const s of [-1, 1]) {
      const tail = mesh(new THREE.BoxGeometry(0.035, 0.16, 0.01), smooth("#141418"), 0.025 * s, onHead(0, EYE_L.y).y - 0.07, -ring * HEAD_SCALE.z - 0.01);
      tail.rotation.z = 0.2 * s;
      head.add(tail);
    }
  } else if (look.glasses && look.glasses !== "none") {
    // each lens centred on its painted eye, turned to face out from the head there
    const round = look.glasses === "round";
    const lens = 0.05;
    const centres = [EYE_L, EYE_R].map((e) => onHead(e.x, e.y, 0.03));
    for (const c of centres) {
      const rim = mesh(new THREE.TorusGeometry(lens, 0.008, 4, round ? 14 : 4), frameMat);
      rim.position.copy(c);
      rim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), c.clone().normalize());
      if (!round) rim.rotateZ(Math.PI / 4);
      head.add(rim);
      if (look.glasses === "shades") {
        // dark round lenses filling the rims
        const tint = mesh(new THREE.CircleGeometry(lens, 14), new THREE.MeshLambertMaterial({ color: "#141418", side: THREE.DoubleSide }));
        tint.position.copy(rim.position);
        tint.quaternion.copy(rim.quaternion);
        head.add(tint);
      }
    }
    const [l, r] = centres;
    const across = r.clone().sub(l).normalize();
    // bridge between the inner rims, arms from the outer rims back over the ears
    headStick(l.clone().addScaledVector(across, lens), r.clone().addScaledVector(across, -lens), 0.009, frameMat);
    headStick(l.clone().addScaledVector(across, -lens), onHead(2, 17.5, 0.015), 0.009, frameMat);
    headStick(r.clone().addScaledVector(across, lens), onHead(30, 17.5, 0.015), 0.009, frameMat);
  }
  if (look.earrings) {
    // small hoops at both ears, in the accent colour
    for (const px of [0.6, 31.4]) {
      const hoop = mesh(new THREE.TorusGeometry(0.02, 0.005, 4, 10), smooth(shade(look.accent!, 1.15)));
      hoop.position.copy(onHead(px, 21, 0.01));
      hoop.rotation.y = Math.PI / 2;
      head.add(hoop);
    }
  }
  body.add(head);

  // what headwear covers, in hair space: hair rooted above the rim is hidden
  // under it. 'sides' is how low it reaches round the sides and back.
  const hatKind =
    specials.has("hunting-hat") ? "tricorne"
    : specials.has("ushanka") ? "ushanka"
    : (look.hat ?? "none") !== "none" ? look.hat!
    : null;
  const COVER: Record<string, { rim: number; sides: number }> = {
    beanie: { rim: 0.085, sides: 0.085 },
    cap: { rim: 0.1, sides: 0.1 },
    bucket: { rim: 0.15, sides: 0.15 },
    tricorne: { rim: 0.12, sides: 0.13 },
    ushanka: { rim: 0.08, sides: -0.2 },
    beret: { rim: 0.2, sides: 0.2 },
  };
  const cover = hatKind ? COVER[hatKind] : null;

  // wolf cut built from flat tapered locks, overlapping in tiers like shingles
  const hair = new THREE.Group();
  hair.position.y = HEAD_Y;
  hair.add(mesh(new THREE.SphereGeometry(0.3, 24, 16, Math.PI * 1.05, Math.PI * 0.9, 0, Math.PI * 0.66), smooth(look.hair, THREE.DoubleSide)));
  const shades = [smooth(look.hair), smooth(shade(look.hair, 1.6)), smooth(shade(look.hair, 1.25))];
  const lockGeo = new Map<string, THREE.BufferGeometry>();
  // a lock hangs down local -y from its root, flat across local x, tip bending out along +x
  const lockShape = (len: number, width: number, bend: number) => {
    const key = `${len}|${width}|${bend}`;
    let geo = lockGeo.get(key);
    if (geo) return geo;
    geo = new THREE.ConeGeometry(width, len, 8, 5).rotateX(Math.PI).translate(0, -len / 2, 0);
    const p = geo.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const t = Math.min(1, Math.max(0, -p.getY(i) / len));
      p.setX(i, p.getX(i) * 0.38 + bend * t * t);
    }
    geo.computeVertexNormals();
    lockGeo.set(key, geo);
    return geo;
  };
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const Z = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  let shadeIdx = 0;
  // a: angle round the head from the front, t: angle down from the crown, lift: how far the lock stands off the scalp
  const lock = (a: number, t: number, len: number, width: number, bend: number, lift = 0.25, twist = 0) => {
    if (cover) {
      // under a hat: locks rooted above the rim would push through it. fringe
      // and crown locks go; the rest come out from just under the rim, shorter.
      const front = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < Math.PI * 0.32;
      const limit = (front ? cover.rim : cover.sides) - 0.025;
      const rootY = 0.275 * Math.cos(t);
      if (rootY > limit) {
        // hats that come down over the ears (sides below the head's middle) hide it all
        if (front || t < Math.PI * 0.2 || cover.sides < 0) return;
        len -= (rootY - limit) * 0.7;
        if (len < 0.09) return;
        t = Math.acos(Math.max(-1, limit / 0.275));
        lift = Math.min(lift, 0.12);
      }
    }
    const n = new THREE.Vector3(Math.sin(a) * Math.sin(t), Math.cos(t), Math.cos(a) * Math.sin(t));
    const down = new THREE.Vector3(Math.sin(a) * Math.cos(t), -Math.sin(t), Math.cos(a) * Math.cos(t));
    Y.copy(down).multiplyScalar(-Math.cos(lift)).addScaledVector(n, -Math.sin(lift)).normalize();
    Z.crossVectors(n, Y).normalize();
    X.crossVectors(Y, Z).normalize();
    basis.makeBasis(X, Y, Z);
    const m = mesh(lockShape(len, width, bend), shades[shadeIdx++ % shades.length]);
    m.position.copy(n).multiplyScalar(0.275);
    m.quaternion.setFromRotationMatrix(basis);
    if (twist) m.rotateY(twist);
    hair.add(m);
  };
  const skipsFace = (a: number, wide = 0.27) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < Math.PI * wide;
  const style = look.hairStyle ?? "wolf";
  const crown = () => {
    for (let k = 0; k < 8; k++) lock((k / 8) * Math.PI * 2 + 0.2, Math.PI * 0.12, 0.17, 0.11, 0.03, 0.18);
  };
  if (style === "wolf" || style === "long") {
    crown();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.1;
      if (skipsFace(a)) continue;
      lock(a, Math.PI * 0.3, 0.21, 0.105, 0.04, 0.18, k % 2 ? 0.12 : -0.12);
    }
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      if (skipsFace(a)) continue;
      lock(a, Math.PI * 0.48, 0.2 + ((k * 5) % 4) * 0.025, 0.095, 0.065, 0.14, (k % 3) * 0.1 - 0.1);
    }
    for (const side of [1, -1]) {
      lock(side * Math.PI * 0.15, Math.PI * 0.17, 0.15, 0.07, 0.03, 0.5, 0.6 * side);
      lock(side * Math.PI * 0.27, Math.PI * 0.36, style === "long" ? 0.42 : 0.27, 0.065, 0.06, 0.1);
      lock(side * Math.PI * 0.36, Math.PI * 0.5, style === "long" ? 0.38 : 0.2, 0.06, 0.08, 0.15);
    }
    if (style === "wolf") {
      for (const [a, len] of [
        [Math.PI * 0.84, 0.27],
        [Math.PI * 0.94, 0.33],
        [Math.PI * 1.06, 0.31],
        [Math.PI * 1.16, 0.26],
      ]) {
        lock(a, Math.PI * 0.6, len, 0.06, 0.09, 0.12);
      }
    } else {
      // long: a curtain of hair down the back, past the shoulders
      for (let k = 0; k < 11; k++) {
        const a = Math.PI * (0.45 + (k / 10) * 1.1);
        lock(a, Math.PI * 0.55, 0.44 + (k % 3) * 0.04, 0.085, 0.05, 0.08, (k % 2) * 0.1);
      }
    }
  } else if (style === "bob") {
    crown();
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.1;
      if (skipsFace(a, 0.22)) continue;
      lock(a, Math.PI * 0.33, 0.24, 0.115, 0.015, 0.12);
    }
    // the rounded edge, tucking under at the chin
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      if (skipsFace(a, 0.24)) continue;
      lock(a, Math.PI * 0.55, 0.15, 0.1, -0.03, 0.06);
    }
  } else if (style === "bun") {
    // pulled back smooth, a bun at the back of the crown, two loose strands
    // under a hat the bun drops to the nape, or hides under flaps that reach it
    if (!cover) {
      hair.add(mesh(new THREE.SphereGeometry(0.115, 14, 10), shades[0], 0, 0.2, -0.2));
      hair.add(mesh(new THREE.TorusGeometry(0.06, 0.02, 4, 10), shades[1], 0, 0.15, -0.155));
    } else if (cover.sides > -0.05) {
      hair.add(mesh(new THREE.SphereGeometry(0.09, 12, 8), shades[0], 0, -0.04, -0.27));
    }
    for (const side of [1, -1]) lock(side * Math.PI * 0.24, Math.PI * 0.4, 0.22, 0.04, 0.04, 0.12);
  } else if (style === "curtain") {
    // middle-parted, falling straight to the chin, longer pieces framing the face
    crown();
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.1;
      if (skipsFace(a, 0.22)) continue;
      lock(a, Math.PI * 0.33, 0.27, 0.105, 0.02, 0.1);
    }
    for (const side of [1, -1]) lock(side * Math.PI * 0.23, Math.PI * 0.34, 0.31, 0.07, 0.035, 0.1);
  } else if (style === "ponytail" || style === "twintails") {
    // smooth sides, gathered into one tail low at the back or two high at the sides
    crown();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.1;
      if (skipsFace(a)) continue;
      lock(a, Math.PI * 0.36, 0.15, 0.11, 0.0, 0.06);
    }
    const tails: [number, number][] = style === "ponytail" ? [[Math.PI, 0.62]] : [[Math.PI * 0.6, 0.4], [-Math.PI * 0.6, 0.4]];
    for (const [a, t] of tails) {
      if (cover && cover.sides < -0.05) continue;
      const tie = mesh(new THREE.TorusGeometry(0.03, 0.013, 4, 10), accent);
      tie.position.set(Math.sin(a) * Math.sin(Math.PI * t) * 0.29, Math.cos(Math.PI * t) * 0.29, Math.cos(a) * Math.sin(Math.PI * t) * 0.29);
      tie.lookAt(tie.position.clone().multiplyScalar(2));
      hair.add(tie);
      const twin = style === "twintails";
      lock(a, Math.PI * t, twin ? 0.42 : 0.4, 0.085, twin ? 0.1 : 0.06, twin ? -0.45 : 0.45);
      lock(a + 0.12, Math.PI * t, twin ? 0.34 : 0.34, 0.07, twin ? 0.13 : 0.09, twin ? -0.5 : 0.4);
    }
  } else if (style === "spiky") {
    // short, pushed up at the crown, tufts sticking out
    for (let k = 0; k < 9; k++) lock((k / 9) * Math.PI * 2 + 0.3, Math.PI * 0.16, 0.13, 0.08, 0.01, 1.3);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (skipsFace(a, 0.2)) continue;
      lock(a, Math.PI * 0.36, 0.13, 0.085, 0.03, 0.9);
    }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.2;
      if (skipsFace(a)) continue;
      lock(a, Math.PI * 0.5, 0.1, 0.08, 0.02, 0.35);
    }
  }
  // buzz: just the cap and the painted hairline

  // hats and headphones ride on the hair, so they follow the head
  if (specials.has("hunting-hat")) {
    // the hunter's tricorne: a low crown, the brim turned up into three walls
    // that meet in points at the front and the two back corners
    const felt = new THREE.MeshLambertMaterial({ map: noiseTexture("#2b2622", 0.25, 11), side: THREE.DoubleSide });
    const SEG = 48;
    const rings: [number, number, boolean][] = [
      [0.3, 0.15, false],
      [0.44, 0.14, true],
      [0.41, 0.29, true],
    ];
    const pos: number[] = [];
    const uv: number[] = [];
    for (const [ri, [r, y, shaped]] of rings.entries())
      for (let j = 0; j <= SEG; j++) {
        const a = (j / SEG) * Math.PI * 2;
        // three corners: front (+z) and the two back quarters
        const k = shaped ? 1 + 0.3 * Math.max(0, Math.cos(3 * a)) ** 4 : 1;
        // walls dip a little between the corners
        const dip = shaped && ri === 2 ? -0.035 * (1 - Math.max(0, Math.cos(3 * a))) : 0;
        pos.push(Math.sin(a) * r * k, y + dip, Math.cos(a) * r * k);
        uv.push((j / SEG) * 3, ri / 2);
      }
    const idx: number[] = [];
    for (let i = 0; i < rings.length - 1; i++)
      for (let j = 0; j < SEG; j++) {
        const a = i * (SEG + 1) + j;
        const b = a + SEG + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const brim = new THREE.BufferGeometry();
    brim.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    brim.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    brim.setIndex(idx);
    brim.computeVertexNormals();
    const tricorne = new THREE.Group();
    tricorne.rotation.x = 0.08;
    tricorne.add(mesh(brim, felt));
    const crown = mesh(new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), felt, 0, 0.15, -0.005);
    crown.scale.y = 0.72;
    tricorne.add(crown);
    tricorne.add(mesh(new THREE.CylinderGeometry(0.303, 0.303, 0.035, 20, 1, true), smooth("#4a3d30", THREE.DoubleSide), 0, 0.17, -0.005));
    hair.add(tricorne);
  } else if (specials.has("ushanka")) {
    // a puffy fur hat. every part is a lathed cross-section, so the flaps are
    // thick and curve round the head: a domed crown, the front flap turned up,
    // a back flap, and two ear flaps hanging down with ties
    const fur = new THREE.MeshLambertMaterial({ map: noiseTexture("#a3876c", 0.45, 5), side: THREE.DoubleSide });
    const furDark = new THREE.MeshLambertMaterial({ map: noiseTexture("#4a3a2e", 0.25, 9), side: THREE.DoubleSide });
    const part = (pts: number[][], from: number, span: number, mat: THREE.Material, segs = 14) => {
      const geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs, from, span);
      hair.add(mesh(geo, mat, 0, 0, -0.01));
      return geo;
    };
    part([[0, 0.41], [0.12, 0.4], [0.24, 0.37], [0.31, 0.3], [0.33, 0.2], [0.325, 0.1], [0.31, 0.07]].reverse(), 0, Math.PI * 2, furDark, 22);
    // closed loops: up the outside, round the edge, back down the inside
    const front = part([[0.32, 0.07], [0.36, 0.08], [0.382, 0.19], [0.385, 0.27], [0.362, 0.3], [0.342, 0.27], [0.325, 0.1]], -1.2, 2.4, fur, 18);
    // the turned-up flap arches: tallest at the front, dropping to the sides
    const fp = front.getAttribute("position");
    for (let i = 0; i < fp.count; i++) {
      const y = fp.getY(i);
      if (y < 0.12) continue;
      const k = Math.cos(Math.atan2(fp.getX(i), fp.getZ(i)));
      fp.setY(i, y + (y - 0.12) * 0.45 * (k - 0.55));
    }
    front.computeVertexNormals();
    // a small brass badge on the flap
    const badge = mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 10).rotateX(Math.PI / 2), smooth("#c9a441"), 0, 0.2, 0.375);
    badge.rotation.x = -0.05;
    hair.add(badge);
    part([[0.31, 0.11], [0.338, 0.1], [0.345, 0.0], [0.34, -0.07], [0.322, -0.09], [0.31, -0.06], [0.305, 0.1]], Math.PI - 1.2, 2.4, fur);
    for (const s of [-1, 1]) {
      part([[0.31, 0.11], [0.345, 0.08], [0.355, -0.06], [0.348, -0.18], [0.325, -0.22], [0.305, -0.18], [0.3, 0.1]], (s * Math.PI) / 2 - 0.5, 1.0, fur, 8);
      const string = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.1, 4), smooth("#2a2420"), 0.325 * s, -0.27, 0.0);
      string.rotation.z = 0.08 * s;
      hair.add(string);
    }
  } else if (look.hat === "beanie") {
    // snug over the crown, rolled cuff above the brows
    const top = mesh(new THREE.SphereGeometry(0.305, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), accent, 0, 0.1, -0.01);
    top.scale.set(1, 0.92, 1);
    hair.add(top);
    hair.add(mesh(new THREE.CylinderGeometry(0.308, 0.312, 0.07, 18, 1, true), smooth(shade(look.accent!, 0.8), THREE.DoubleSide), 0, 0.12, -0.01));
    hair.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), smooth(shade(look.accent!, 1.2)), 0, 0.4, -0.01));
  } else if (look.hat === "cap") {
    hair.add(mesh(new THREE.SphereGeometry(0.3, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), accent, 0, 0.1, -0.01));
    const brim = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.016, 14, 1, false, -Math.PI / 2, Math.PI), accent, 0, 0.12, 0.22);
    brim.rotation.x = 0.15;
    hair.add(brim);
  } else if (look.hat === "bucket") {
    hair.add(mesh(new THREE.CylinderGeometry(0.23, 0.29, 0.17, 18), accent, 0, 0.27, -0.01));
    const brim = mesh(new THREE.CylinderGeometry(0.29, 0.37, 0.05, 18, 1, true), smooth(look.accent!, THREE.DoubleSide), 0, 0.17, -0.01);
    hair.add(brim);
  } else if (look.hat === "beret") {
    // a soft flat disc tipped to one side, with a little stalk
    const beret = mesh(new THREE.SphereGeometry(0.29, 18, 10), accent, 0.04, 0.23, -0.02);
    beret.scale.set(1, 0.34, 1);
    beret.rotation.z = -0.22;
    hair.add(beret);
    hair.add(mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.035, 5), accent, -0.01, 0.335, -0.02));
  } else if (look.hat === "headband") {
    // a soft band over the crown, sitting behind the fringe
    const band = mesh(new THREE.TorusGeometry(0.302, 0.022, 6, 28, Math.PI), accent, 0, 0.0, 0.0);
    // ear to ear over the top, leaning back a little off the fringe
    band.rotation.x = -0.15;
    hair.add(band);
  } else if (look.hat === "flower") {
    // a flower clip above the right ear: five petals round a centre
    const clip = new THREE.Group();
    clip.position.set(0.27, 0.14, 0.15);
    clip.lookAt(clip.position.clone().multiplyScalar(2));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const petal = mesh(new THREE.SphereGeometry(0.034, 8, 6), accent, Math.cos(a) * 0.036, Math.sin(a) * 0.036, 0);
      petal.scale.z = 0.5;
      clip.add(petal);
    }
    clip.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), smooth("#e8c45a"), 0, 0, 0.01));
    hair.add(clip);
  }
  if (specials.has("cat-ears") && !specialHat && (look.hat ?? "none") === "none") {
    const fur = smooth(look.hair);
    const inner = smooth("#e3a3a8");
    for (const s of [-1, 1]) {
      const ear = mesh(new THREE.ConeGeometry(0.085, 0.17, 4), fur, 0.165 * s, 0.25, -0.02);
      ear.rotation.set(0, Math.PI / 4, -0.38 * s);
      hair.add(ear);
      const pink = mesh(new THREE.ConeGeometry(0.05, 0.11, 4), inner, 0.16 * s, 0.24, 0.015);
      pink.rotation.set(0, Math.PI / 4, -0.38 * s);
      hair.add(pink);
    }
  }
  if (look.headphones && !specialHat) {
    const band = look.hat === "none" ? 0.33 : 0.36;
    hair.add(mesh(new THREE.TorusGeometry(band, 0.018, 4, 18, Math.PI), frameMat, 0, -0.02, 0));
    for (const s of [-1, 1]) {
      hair.add(mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 12).rotateZ(Math.PI / 2), accent, (band + 0.01) * s, -0.04, 0));
      hair.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12).rotateZ(Math.PI / 2), frameMat, (band + 0.05) * s, -0.04, 0));
    }
  }
  // forty-odd locks, hat and headphones drawn as a handful of meshes
  mergeChildren(hair);
  body.add(hair);

  return { root, body, arms, head, hair };
}
