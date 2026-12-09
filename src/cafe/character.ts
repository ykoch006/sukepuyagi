import * as THREE from "three";
import { mergeChildren } from "./batch";

// the /drive character: big smooth head with a painted pixel face, gumdrop coat,
// stubby arms, layered wolf-cut hair. about 1.1 m tall, faces +z, base at y = 0.
// colours are now an appearance so the same build serves every patron.

export const HAIR_STYLES = ["wolf", "bob", "long", "bun", "buzz"] as const;
export const FACES = ["calm", "smile", "sleepy", "bright"] as const;
export const OUTFITS = ["coat", "hoodie", "sweater", "haori"] as const;
export const GLASSES = ["none", "round", "square"] as const;
export const HATS = ["none", "beanie", "cap", "bucket"] as const;

// special pieces, bought with aura. each takes a slot and replaces what's
// normally worn there (a hat, glasses, a scarf, the outfit)
export const SPECIALS = {
  blindfold: { name: "blindfold", slot: "eyes" },
  "hunting-hat": { name: "hunting hat", slot: "head" },
  "high-collar": { name: "high collar", slot: "neck" },
  suit: { name: "suit and tie", slot: "body" },
  "cat-ears": { name: "cat ears", slot: "ears" },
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
  specials?: SpecialId[];
};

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
      : style === "bun" ? Math.max(0, curtain[i] - 3) + chop[i] // swept back, a few strands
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
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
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
  body.add(mesh(new THREE.LatheGeometry(profile, 20), smooth(look.coat)));

  if (look.bag) {
    const bag = mesh(new THREE.CapsuleGeometry(0.06, 0.05, 4, 8), smooth(look.bag), -0.18, 0.2, 0.03);
    bag.rotation.z = Math.PI / 2;
    body.add(bag);
  }

  const arms: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.12 * side, 0.43, 0);
    shoulder.add(mesh(new THREE.CapsuleGeometry(0.038, 0.13, 4, 8), smooth(look.coat), 0, -0.09, 0));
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

  if (specials.has("suit")) {
    // shirt front in the V, lapels either side, a tie in the accent colour
    const shirt = new THREE.BufferGeometry().setFromPoints([V(-0.062, 0.53, 0.088), V(0.062, 0.53, 0.088), V(0, 0.32, 0.158)]);
    shirt.computeVertexNormals();
    body.add(mesh(shirt, smooth("#e8e6e0", THREE.DoubleSide)));
    for (const s of [-1, 1]) stick(V(0.07 * s, 0.535, 0.082), V(0.008 * s, 0.315, 0.162), 0.03, 0.012, coatShade);
    stick(V(0, 0.515, 0.1), V(0, 0.33, 0.162), 0.026, 0.01, accent);
    body.add(mesh(new THREE.BoxGeometry(0.03, 0.025, 0.02), accent, 0, 0.515, 0.1));
    for (const y of [0.24, 0.3]) body.add(mesh(new THREE.SphereGeometry(0.01, 6, 4), coatShade, 0.025, y, 0.168));
  } else if (look.outfit === "hoodie") {
    // hood bunched behind the neck, a front pocket, drawstrings
    const hood = mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), smooth(look.coat, THREE.DoubleSide), 0, 0.5, -0.09);
    hood.scale.set(1.15, 0.75, 0.85);
    hood.rotation.x = -0.9;
    body.add(hood);
    const pocket = mesh(new THREE.BoxGeometry(0.17, 0.08, 0.02), coatShade, 0, 0.2, 0.165);
    pocket.rotation.x = -0.12;
    body.add(pocket);
    for (const s of [-1, 1]) stick(V(0.035 * s, 0.52, 0.075), V(0.04 * s, 0.4, 0.135), 0.008, 0.008, accent);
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
  } else {
    // a plain coat: two buttons
    for (const y of [0.25, 0.36]) body.add(mesh(new THREE.SphereGeometry(0.012, 6, 4), coatShade, 0, y, 0.165 - (y - 0.25) * 0.15));
  }

  if (specials.has("high-collar")) {
    // a tall stiff collar standing up over the mouth, a gold button at the throat
    const collar = mesh(new THREE.CylinderGeometry(0.287, 0.15, 0.25, 22, 1, true), smooth("#1a1e2c", THREE.DoubleSide), 0, 0.565, 0);
    collar.scale.z = 0.97;
    body.add(collar);
    body.add(mesh(new THREE.TorusGeometry(0.287, 0.01, 4, 22).rotateX(Math.PI / 2), smooth("#10131c"), 0, 0.69, 0));
    stick(V(0, 0.45, 0.16), V(0, 0.685, 0.272), 0.008, 0.008, smooth("#0c0e14"));
    const button = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.01, 10).rotateX(Math.PI / 2), smooth("#c9a441"), 0, 0.5, 0.19);
    button.rotation.x = -0.4;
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
    }
    const [l, r] = centres;
    const across = r.clone().sub(l).normalize();
    // bridge between the inner rims, arms from the outer rims back over the ears
    headStick(l.clone().addScaledVector(across, lens), r.clone().addScaledVector(across, -lens), 0.009, frameMat);
    headStick(l.clone().addScaledVector(across, -lens), onHead(2, 17.5, 0.015), 0.009, frameMat);
    headStick(r.clone().addScaledVector(across, lens), onHead(30, 17.5, 0.015), 0.009, frameMat);
  }
  body.add(head);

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
    hair.add(mesh(new THREE.SphereGeometry(0.115, 14, 10), shades[0], 0, 0.2, -0.2));
    hair.add(mesh(new THREE.TorusGeometry(0.06, 0.02, 4, 10), shades[1], 0, 0.15, -0.155));
    for (const side of [1, -1]) lock(side * Math.PI * 0.24, Math.PI * 0.4, 0.22, 0.04, 0.04, 0.12);
  }
  // buzz: just the cap and the painted hairline

  // hats and headphones ride on the hair, so they follow the head
  if (specials.has("hunting-hat")) {
    // a wide-brimmed hunter's hat: brim curling up at the sides, dipping front and back
    const felt = smooth("#26221e", THREE.DoubleSide);
    hair.add(mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.22, 16), felt, 0, 0.32, -0.01));
    hair.add(mesh(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 16, 1, true), smooth("#4a3a2c", THREE.DoubleSide), 0, 0.235, -0.01));
    const brimGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.02, 28, 1);
    const bp = brimGeo.getAttribute("position");
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i) / 0.5;
      const z = bp.getZ(i) / 0.5;
      bp.setY(i, bp.getY(i) + 0.11 * x * x * Math.abs(x) - 0.04 * z * z);
    }
    brimGeo.computeVertexNormals();
    const brim = mesh(brimGeo, felt, 0, 0.2, -0.01);
    brim.rotation.x = 0.06;
    hair.add(brim);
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
  }
  if (specials.has("cat-ears")) {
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
  if (look.headphones) {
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
