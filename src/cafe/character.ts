import * as THREE from "three";

// a cat-headed patron on the /drive body: a big faceted head, wide at the top and
// tapering to a soft chin, pyramid ears, a flat pixel face, slim coat, stubby
// arms with paws. about 1.1 m tall, faces +z, base at y = 0.

export type Appearance = {
  fur: string;
  coat: string;
  bag?: string;
};

export const DEFAULT_LOOK: Appearance = { fur: "#121216", coat: "#1c2130", bag: "#2a2c33" };

function smooth(color: string, side: THREE.Side = THREE.FrontSide) {
  return new THREE.MeshLambertMaterial({ color, side });
}

function faceted(color: string) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true });
}

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// pixel face painted round the lathe head. u runs round the head with the front
// at u = 0.5; canvas rows run from the crown (top) down to the chin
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
  px(0, 0, look.fur, W, H);
  // features in cream on dark fur, in ink on light fur
  const light = new THREE.Color(look.fur).getHSL({ h: 0, s: 0, l: 0 }).l > 0.45;
  const mark = light ? "#1b1317" : "#ece4d2";
  const pupil = light ? "#ece4d2" : "#121216";
  const cx = 32;
  // big round eyes with the pupils set low and inward
  for (const [x, inward] of [[cx - 8, 2], [cx + 5, 0]] as const) {
    px(x, 11, mark, 3, 3);
    px(x + inward, 12, pupil, 1, 2);
  }
  // pink nose, a small smile under it, a whisker tick each side
  px(cx - 1, 15, "#d98a8a", 2, 1);
  px(cx - 2, 16, mark);
  px(cx + 1, 16, mark);
  px(cx - 1, 17, mark, 2, 1);
  px(cx - 11, 15, mark, 2, 1);
  px(cx + 9, 15, mark, 2, 1);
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
    shoulder.add(mesh(new THREE.IcosahedronGeometry(0.045, 0), faceted(look.fur), 0, -0.18, 0.005));
    shoulder.rotation.z = 0.25 * side;
    body.add(shoulder);
    arms.push(shoulder);
  }

  // the head: a twelve-sided lathe, broad brow, full cheeks, soft point at the chin
  const head = new THREE.Group();
  head.position.y = HEAD_Y;
  const profile2 = [
    [0, -0.25],
    [0.09, -0.23],
    [0.19, -0.15],
    [0.27, -0.03],
    [0.31, 0.09],
    [0.3, 0.19],
    [0.22, 0.27],
    [0, 0.3],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const skullGeo = new THREE.LatheGeometry(profile2, 12, -Math.PI, Math.PI * 2);
  const skull = mesh(skullGeo, new THREE.MeshLambertMaterial({ map: faceTexture(look), flatShading: true }));
  // a touch flatter front to back, so the face reads like a drawing
  skull.scale.set(1, 1, 0.86);
  head.add(skull);
  body.add(head);

  // ears ride in the hair group so they pick up its sway
  const hair = new THREE.Group();
  hair.position.y = HEAD_Y;
  const inner = "#" + new THREE.Color(look.fur).lerp(new THREE.Color("#c98a8a"), 0.45).getHexString();
  for (const side of [1, -1]) {
    const ear = new THREE.Group();
    ear.position.set(0.17 * side, 0.23, -0.02);
    ear.rotation.set(-0.08, 0, -0.38 * side);
    const outer = mesh(new THREE.ConeGeometry(0.1, 0.22, 4), faceted(look.fur), 0, 0.09, 0);
    outer.rotation.y = Math.PI / 4;
    const lining = mesh(new THREE.ConeGeometry(0.055, 0.13, 3), faceted(inner), 0, 0.07, 0.045);
    ear.add(outer, lining);
    hair.add(ear);
  }
  body.add(hair);

  return { root, body, arms, head, hair };
}
