import * as THREE from "three";
import { mergeChildren } from "./batch";

// the /drive character: big smooth head with a painted pixel face, gumdrop coat,
// stubby arms, layered wolf-cut hair. about 1.1 m tall, faces +z, base at y = 0.
// colours are now an appearance so the same build serves every patron.

export type Appearance = {
  skin: string;
  hair: string;
  coat: string;
  bag?: string;
};

export const DEFAULT_LOOK: Appearance = { skin: "#ecd2be", hair: "#0c0c11", coat: "#1c2130", bag: "#2a2c33" };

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
  // curtain bangs: parted in the middle, sweeping longer toward the temples, choppy ends
  const bangs = [7, 7, 6, 5, 5, 4, 3, 2, 0, 2, 3, 4, 5, 5, 6, 7, 7];
  const chop = [0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0];
  for (let x = cx - 8; x <= cx + 8; x++) {
    const i = x - (cx - 8);
    px(x, 12, look.hair, 1, bangs[i] + chop[i]);
  }
  const ink = "#1b1317";
  px(cx - 6, 18, ink, 4, 1);
  px(cx - 7, 17, ink);
  px(cx + 3, 18, ink, 4, 1);
  px(cx + 7, 17, ink);
  px(cx - 5, 19, ink, 2, 1);
  px(cx + 4, 19, ink, 2, 1);
  px(cx - 7, 21, "#e8a49b", 2, 1);
  px(cx + 6, 21, "#e8a49b", 2, 1);
  px(cx, 23, "#a05a57", 1, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// where the head sits on the body; poses move it relative to this
export const HEAD_Y = 0.8;

export type Figure = {
  root: THREE.Group;
  body: THREE.Group;
  arms: THREE.Group[];
  head: THREE.Group;
  hair: THREE.Group;
};

export function buildFigure(look: Appearance = DEFAULT_LOOK): Figure {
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

  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  const skull = mesh(new THREE.SphereGeometry(0.29, 28, 20), new THREE.MeshLambertMaterial({ map: faceTexture(look) }));
  skull.scale.set(1, 0.94, 0.96);
  head.add(skull);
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
  const skipsFace = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < Math.PI * 0.27;
  for (let k = 0; k < 8; k++) lock((k / 8) * Math.PI * 2 + 0.2, Math.PI * 0.12, 0.17, 0.11, 0.03, 0.18);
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
    lock(side * Math.PI * 0.27, Math.PI * 0.36, 0.27, 0.065, 0.06, 0.1);
    lock(side * Math.PI * 0.36, Math.PI * 0.5, 0.2, 0.06, 0.08, 0.15);
  }
  for (const [a, len] of [
    [Math.PI * 0.84, 0.27],
    [Math.PI * 0.94, 0.33],
    [Math.PI * 1.06, 0.31],
    [Math.PI * 1.16, 0.26],
  ]) {
    lock(a, Math.PI * 0.6, len, 0.06, 0.09, 0.12);
  }
  // forty-odd locks drawn as three meshes
  mergeChildren(hair);
  body.add(hair);

  return { root, body, arms, head, hair };
}
