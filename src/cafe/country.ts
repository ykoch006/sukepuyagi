// the countryside past the west edge of town: the back road carries on out as a
// wide national route and runs a loop through low hills. rice paddies stepped
// along it, cedar woods on the slopes, farmhouses, wooden poles and wires, a
// shrine, a glowing vending machine, mountains all round, and the expressway
// striding on over the fields. the ground has height, which the drive game's
// physics rides on.

import * as THREE from "three";
import { mergeChildren } from "./batch";

export type Circle = { x: number; z: number; r: number };
export type Rect = { x0: number; x1: number; z0: number; z1: number };
export type Country = {
  group: THREE.Group;
  height: (x: number, z: number) => number;
  onRoad: (x: number, z: number) => boolean;
  // inside the countryside (for the camera, and for telling when you're out of town)
  contains: (x: number, z: number) => boolean;
  trees: Circle[];
  boxes: Rect[];
  update: (time: number) => void;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// dark at night: lit colour for headlights and lamps, plus a dim glow so it reads at all
const night = (color: string, glow = "#121a1c", extra: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, emissive: glow, ...extra });
function canvasTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

// start: where the town's back road leaves town (its centre line), and how wide it is there
export function buildCountry(start: { x: number; z: number }, townWidth: number, highway: { y: number; half: number; z: number }): Country {
  const group = new THREE.Group();
  const C = { x: -135, z: 45 };
  const WIDE = 18;
  const TAPER = 24;

  // ── the ground ──
  const height = (x: number, z: number) => {
    const fade = smooth(start.x - 6, start.x - 52, x);
    if (fade <= 0) return 0;
    // a valley for the expressway to run along, cutting through the mountains
    const valley = smooth(9, 34, Math.abs(z - highway.z));
    const hills = 2.6 * Math.sin(x / 31 + 1.3) * Math.cos(z / 27) + 1.8 * Math.sin((x - z) / 19) + 1.2 * Math.cos((x + 2 * z) / 43) + 1.4;
    const ring = smooth(92, 145, Math.hypot(x - C.x, z - C.z)) * 34;
    return fade * (hills * (0.25 + 0.75 * valley) + ring * valley);
  };

  // ── the road: out along the expressway, then a loop round the hills ──
  const loop = [
    [-66, 48], [-80, 22], [-102, -2], [-135, -22], [-170, -14], [-200, 10],
    [-214, 45], [-204, 80], [-175, 104], [-135, 113], [-100, 100], [-78, 74],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(loop, true, "centripetal");
  const pts: { x: number; z: number; half: number }[] = [];
  // the lead-in from town, widening from the town road to the full width
  const leadEnd = loop[0];
  const leadLen = start.x - leadEnd.x;
  for (let d = 0; d < leadLen; d += 2) pts.push({ x: start.x - d, z: start.z + ((leadEnd.z - start.z) * d) / leadLen, half: 0 });
  const loopLen = curve.getLength();
  for (let d = 0; d <= loopLen; d += 2) {
    const p = curve.getPointAt(d / loopLen);
    pts.push({ x: p.x, z: p.z, half: 0 });
  }
  pts.forEach((p, i) => (p.half = (townWidth + (WIDE - townWidth) * smooth(0, TAPER, i * 2)) / 2));
  const leadCount = Math.ceil(leadLen / 2);

  // nearest point on the road, looked up through a coarse grid
  const CELL = 16;
  const grid = new Map<string, number[]>();
  pts.forEach((p, i) => {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  // distance from the road's edge (negative on it)
  const edge = (x: number, z: number) => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const i of grid.get(`${cx + a},${cz + b}`) ?? []) {
          const p = pts[i];
          const q = pts[i + 1] ?? (i >= leadCount ? pts[leadCount] : null);
          let d: number;
          if (q) {
            const vx = q.x - p.x;
            const vz = q.z - p.z;
            const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (z - p.z) * vz) / (vx * vx + vz * vz || 1)));
            d = Math.hypot(x - p.x - vx * t, z - p.z - vz * t);
          } else d = Math.hypot(x - p.x, z - p.z);
          best = Math.min(best, d - p.half);
        }
    return best;
  };
  const onRoad = (x: number, z: number) => x < start.x && edge(x, z) < 0;

  // terrain mesh, coloured by height: low fields, wooded slopes, bare tops
  const X0 = -360;
  const X1 = start.x + 0.2;
  const Z0 = -150;
  const Z1 = 245;
  const terrain = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, Math.round((X1 - X0) / 2.5), Math.round((Z1 - Z0) / 2.5)).rotateX(-Math.PI / 2);
  const pos = terrain.getAttribute("position") as THREE.BufferAttribute;
  const cols: number[] = [];
  const cLow = new THREE.Color("#4a6a3a");
  const cWood = new THREE.Color("#2c4a2e");
  const cHigh = new THREE.Color("#4a5048");
  const cVerge = new THREE.Color("#5a6a44");
  const tmp = new THREE.Color();
  const r = rng(5150);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (X0 + X1) / 2;
    const z = pos.getZ(i) + (Z0 + Z1) / 2;
    const h = height(x, z);
    pos.setXYZ(i, x, h - 0.02, z);
    const e = edge(x, z);
    tmp.copy(cLow).lerp(cWood, smooth(2, 9, h)).lerp(cHigh, smooth(20, 32, h));
    if (e < 6) tmp.lerp(cVerge, 0.6);
    tmp.offsetHSL(0, 0, (r() - 0.5) * 0.04);
    cols.push(tmp.r, tmp.g, tmp.b);
  }
  terrain.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  terrain.computeVertexNormals();
  // snow lies on anything flat enough to hold it; steep banks and the verge show through
  {
    const nrm = terrain.getAttribute("normal") as THREE.BufferAttribute;
    const snow = new THREE.Color("#dfe2ec");
    for (let i = 0; i < pos.count; i++) {
      const flat = smooth(0.86, 0.97, nrm.getY(i));
      tmp.setRGB(cols[i * 3], cols[i * 3 + 1], cols[i * 3 + 2]).lerp(snow, 0.25 + 0.65 * flat);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    terrain.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  }
  const ground = new THREE.Mesh(terrain, night("#ffffff", "#0e1612", { vertexColors: true }));
  ground.receiveShadow = true;
  group.add(ground);

  const boxes: Rect[] = [];
  const trees: Circle[] = [];

  // ── the road surface, draped on the ground ──
  // the drive game's road: pale edges, darker worn wheel tracks, a lighter
  // middle, shaded across in vertex colours (no painted lines)
  {
    const across = [-1, -0.55, 0, 0.55, 1];
    const shades = ["#c4c9d1", "#6f747d", "#959aa3", "#6f747d", "#c4c9d1"].map((h) => new THREE.Color(h));
    const verts: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const n = pts.length;
    const at = (i: number) => (i < n ? pts[i] : pts[leadCount]);
    const rr = rng(4242);
    for (let i = 0; i <= n; i++) {
      const p = at(i);
      const nx = at(Math.min(i + 1, n));
      const o = i === 0 ? p : at(i - 1);
      let tx = nx.x - o.x;
      let tz = nx.z - o.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      for (let j = 0; j < across.length; j++) {
        const off = across[j] * p.half;
        const x = p.x - tz * off;
        const z = p.z + tx * off;
        verts.push(x, height(x, z) + 0.06, z);
        const c = shades[j].clone().multiplyScalar(0.96 + rr() * 0.06);
        col.push(c.r, c.g, c.b);
      }
      if (i > 0) {
        const a0 = (i - 1) * across.length;
        for (let j = 0; j < across.length - 1; j++) idx.push(a0 + j, a0 + j + across.length, a0 + j + 1, a0 + j + 1, a0 + j + across.length, a0 + j + 1 + across.length);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const road = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#1a1c22", side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    road.receiveShadow = true;
    group.add(road);
  }
  // white roadside posts, both sides, as along the drive game's roads
  {
    const postGeo = new THREE.BoxGeometry(0.12, 0.9, 0.12).translate(0, 0.45, 0);
    const spots: THREE.Matrix4[] = [];
    for (let i = leadCount + 6; i < pts.length - 1; i += 6) {
      const p = pts[i];
      const nx = pts[i + 1];
      const l = Math.hypot(nx.x - p.x, nx.z - p.z) || 1;
      for (const k of [-1, 1]) {
        const off = k * (p.half + 0.9);
        const x = p.x - ((nx.z - p.z) / l) * off;
        const z = p.z + ((nx.x - p.x) / l) * off;
        spots.push(new THREE.Matrix4().makeTranslation(x, height(x, z), z));
        trees.push({ x, z, r: 0.12 });
      }
    }
    const posts = new THREE.InstancedMesh(postGeo, night("#e8e8e2", "#2a2a28"), spots.length);
    spots.forEach((m, i) => posts.setMatrixAt(i, m));
    group.add(posts);
  }

  const taken: Rect[] = [];
  const free = (x: number, z: number, pad: number) => !taken.some((t) => x > t.x0 - pad && x < t.x1 + pad && z > t.z0 - pad && z < t.z1 + pad);

  // ── farmhouses: plaster and dark timber, tiled gable roofs, lit windows ──
  const plaster = night("#d8d0bc", "#1e1c18");
  const timber = night("#4a3424", "#120c08");
  const tile = night("#2e3644", "#0c0e14");
  const windowLit = new THREE.MeshBasicMaterial({ color: "#f2c878" });
  const house = (x: number, z: number, yaw: number, s: number) => {
    const h = new THREE.Group();
    const w = 8 * s;
    const d = 6 * s;
    // on a slope: the floor sits at the highest ground under it, on a stone
    // base that reaches down to the lowest, so no corner floats
    let lo = Infinity;
    let hi = -Infinity;
    for (const a of [-0.55, 0, 0.55])
      for (const b of [-0.55, 0, 0.55]) {
        const lx = a * (w + 1);
        const lz = b * (d + 1);
        const g = height(x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw));
        lo = Math.min(lo, g);
        hi = Math.max(hi, g);
      }
    const y = hi;
    h.position.set(x, y, z);
    h.rotation.y = yaw;
    const plinthH = y - lo + 0.6;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, plinthH, d + 0.8), night("#6a665e", "#14130f"));
    plinth.position.y = 0.15 - plinthH / 2;
    h.add(plinth);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 3.4, d), plaster);
    body.position.y = 1.7;
    h.add(body);
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 1.1, d + 0.1), timber);
    base.position.y = 0.55;
    h.add(base);
    // a gable roof: two tiled slopes meeting at a ridge along the length,
    // plaster triangles closing the ends, eaves out past the walls
    const pitch = 0.55;
    const rise = (d / 2) * Math.tan(pitch);
    const slope = (d / 2 + 0.9) / Math.cos(pitch);
    for (const k of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.18, slope), tile);
      plane.rotation.x = k * pitch;
      plane.position.set(0, 3.4 + rise - (Math.sin(pitch) * slope) / 2 + 0.12, (k * Math.cos(pitch) * slope) / 2);
      h.add(plane);
      const gable = new THREE.Mesh(
        new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)])).rotateY(Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: "#d8d0bc", emissive: "#1e1c18", side: THREE.DoubleSide }),
      );
      gable.position.set((k * w) / 2, 3.4, 0);
      h.add(gable);
    }
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.5, 0.22, 0.3), tile);
    ridge.position.y = 3.4 + rise + 0.14;
    h.add(ridge);
    for (const k of [-0.25, 0.25]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1 * s, 0.8), windowLit);
      win.position.set(k * w, 2.1, d / 2 + 0.02);
      h.add(win);
    }
    h.traverse((o) => (o.castShadow = true));
    group.add(h);
    const R = Math.max(w, d) / 2 + 0.6;
    boxes.push({ x0: x - R * 0.85, x1: x + R * 0.85, z0: z - R * 0.85, z1: z + R * 0.85 });
    taken.push({ x0: x - R - 3, x1: x + R + 3, z0: z - R - 3, z1: z + R + 3 });
  };
  // set back from the road at intervals, facing it
  const hr = rng(77);
  for (let i = leadCount + 20; i < pts.length - 10; i += 38) {
    const p = pts[i];
    const q = pts[i + 1];
    const tx = q.x - p.x;
    const tz = q.z - p.z;
    const l = Math.hypot(tx, tz);
    const side = hr() < 0.5 ? -1 : 1;
    const off = WIDE / 2 + 9 + hr() * 6;
    const x = p.x - (tz / l) * off * side;
    const z = p.z + (tx / l) * off * side;
    if (Math.abs(z - highway.z) < highway.half + 6 || edge(x, z) < 6) continue;
    house(x, z, Math.atan2(-(x - p.x), -(z - p.z)), 0.8 + hr() * 0.4);
  }

  // ── rice fields in winter: snow over the stubble, draped smoothly on the ground,
  // corners rounded, a strip of bare earth bank between each. all one mesh.
  const fieldTex = canvasTexture(64, 64, (g) => {
    g.fillStyle = "#e4e6ee";
    g.fillRect(0, 0, 64, 64);
    // stubble rows poking through, softened
    for (let y = 4; y < 64; y += 8) {
      g.fillStyle = "rgba(120,110,90,0.35)";
      g.fillRect(0, y, 64, 2);
      g.fillStyle = "rgba(120,110,90,0.18)";
      g.fillRect(0, y - 1, 64, 1);
      g.fillRect(0, y + 2, 64, 1);
    }
  }, [1, 1]);
  fieldTex.magFilter = THREE.LinearFilter;
  fieldTex.minFilter = THREE.LinearMipmapLinearFilter;
  fieldTex.generateMipmaps = true;
  const P = 12;
  const SEG = 8;
  const fv: number[] = [];
  const fu: number[] = [];
  const fi: number[] = [];
  const cornerR = 1.4;
  for (let x = start.x - 30; x > -210; x -= P + 1.2)
    for (let z = -60; z < 150; z += P + 1.2) {
      const cx = x - P / 2;
      const cz = z + P / 2;
      const e = edge(cx, cz);
      if (e < 3 || e > 42) continue;
      if (Math.abs(cz - highway.z) < highway.half + 2) continue;
      if (Math.hypot(cx - C.x, cz - C.z) > 98 || !free(cx, cz, 0)) continue;
      const hs = [height(cx - P / 2, cz - P / 2), height(cx + P / 2, cz - P / 2), height(cx - P / 2, cz + P / 2), height(cx + P / 2, cz + P / 2)];
      if (Math.max(...hs) - Math.min(...hs) > 2.4) continue;
      const rot = (Math.floor(cx + cz) & 1) * (Math.PI / 2);
      const base = fv.length / 3;
      for (let j = 0; j <= SEG; j++)
        for (let i = 0; i <= SEG; i++) {
          let u = i / SEG - 0.5;
          let v = j / SEG - 0.5;
          // pull the corners in to round them off
          const lim = 0.5 - cornerR / P;
          const du = Math.abs(u) - lim;
          const dv = Math.abs(v) - lim;
          if (du > 0 && dv > 0) {
            const l = Math.hypot(du, dv);
            const k = cornerR / P / l;
            if (k < 1) {
              u = Math.sign(u) * (lim + du * k);
              v = Math.sign(v) * (lim + dv * k);
            }
          }
          const px = cx + u * P;
          const pz = cz + v * P;
          fv.push(px, height(px, pz) + 0.09, pz);
          const uu = rot ? v + 0.5 : u + 0.5;
          const vv = rot ? u + 0.5 : v + 0.5;
          fu.push(uu * 2, vv * 2);
        }
      for (let j = 0; j < SEG; j++)
        for (let i = 0; i < SEG; i++) {
          const a0 = base + j * (SEG + 1) + i;
          fi.push(a0, a0 + SEG + 1, a0 + 1, a0 + 1, a0 + SEG + 1, a0 + SEG + 2);
        }
      taken.push({ x0: cx - P / 2, x1: cx + P / 2, z0: cz - P / 2, z1: cz + P / 2 });
    }
  const fieldGeo = new THREE.BufferGeometry();
  fieldGeo.setAttribute("position", new THREE.Float32BufferAttribute(fv, 3));
  fieldGeo.setAttribute("uv", new THREE.Float32BufferAttribute(fu, 2));
  fieldGeo.setIndex(fi);
  fieldGeo.computeVertexNormals();
  const fields = new THREE.Mesh(
    fieldGeo,
    new THREE.MeshLambertMaterial({ map: fieldTex, emissive: "#2a2c3a", polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  );
  fields.receiveShadow = true;
  // (vertex-colour-free but textured: keep it out of the plain merge)
  fields.userData.keep = true;
  group.add(fields);

  // ── woods: cedars and round broadleaf trees, thickest on the slopes ──
  const cedarGeo = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
  const roundGeo = new THREE.IcosahedronGeometry(1, 0).translate(0, 1, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1, 5).translate(0, 0.5, 0);
  const cedars: THREE.Matrix4[] = [];
  const rounds: THREE.Matrix4[] = [];
  const trunks: THREE.Matrix4[] = [];
  const tr = rng(9091);
  const q = new THREE.Quaternion();
  for (let n = 0; n < 9000 && cedars.length + rounds.length < 2600; n++) {
    const x = X0 + 10 + tr() * (X1 - X0 - 18);
    const z = Z0 + 10 + tr() * (Z1 - Z0 - 20);
    const h = height(x, z);
    const e = edge(x, z);
    if (e < 4 || !free(x, z, 1.5)) continue;
    if (Math.abs(z - highway.z) < highway.half + 3 && x < start.x - 10) continue;
    // sparse on the flat, thick on the hills
    if (tr() > 0.15 + smooth(1.5, 7, h) * 0.85) continue;
    const s = 0.7 + tr() * 0.7;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr() * 6.28);
    const cedar = tr() < 0.65;
    const tall = cedar ? 6 + tr() * 5 : 3.5 + tr() * 2;
    trunks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.1, z), q, new THREE.Vector3(s, cedar ? tall * 0.35 : 2.2 * s, s)));
    if (cedar) cedars.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h + tall * 0.18, z), q, new THREE.Vector3(1.4 * s, tall, 1.4 * s)));
    else rounds.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h + 1.2 * s, z), q, new THREE.Vector3(1.9 * s, 1.5 * s, 1.9 * s)));
    if (e < 14) trees.push({ x, z, r: 0.35 });
  }
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], tint?: () => THREE.Color) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mx, i) => {
      m.setMatrixAt(i, mx);
      if (tint) m.setColorAt(i, tint());
    });
    m.castShadow = true;
    group.add(m);
  };
  const leafTint = (base: string) => () => new THREE.Color(base).offsetHSL((tr() - 0.5) * 0.04, 0, (tr() - 0.5) * 0.12);
  instanced(cedarGeo, night("#ffffff", "#141a1e"), cedars, leafTint("#4a5e54"));
  instanced(roundGeo, night("#ffffff", "#161a1c"), rounds, leafTint("#6a7468"));
  instanced(trunkGeo, night("#3a2a1e", "#0c0806"), trunks);

  // ── wooden poles along the road, wires sagging between ──
  const poleMat = night("#5a4636", "#100c08");
  const wire: number[] = [];
  let prevTop: THREE.Vector3 | null = null;
  for (let i = leadCount + 4; i < pts.length; i += 15) {
    const p = pts[i];
    const nx = pts[Math.min(i + 1, pts.length - 1)];
    const tx = nx.x - p.x;
    const tz = nx.z - p.z;
    const l = Math.hypot(tx, tz) || 1;
    const off = WIDE / 2 + 2.2;
    const x = p.x - (tz / l) * off;
    const z = p.z + (tx / l) * off;
    const y = height(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 8, 6), poleMat);
    pole.position.set(x, y + 4, z);
    group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), poleMat);
    arm.position.set(x, y + 7.4, z);
    arm.rotation.y = Math.atan2(tx, tz);
    group.add(arm);
    trees.push({ x, z, r: 0.25 });
    const top = new THREE.Vector3(x, y + 7.45, z);
    if (prevTop && prevTop.distanceTo(top) < 40) {
      let last = prevTop.clone();
      for (let s = 1; s <= 8; s++) {
        const t = s / 8;
        const pt = new THREE.Vector3().lerpVectors(prevTop, top, t);
        pt.y -= 1.1 * 4 * t * (1 - t);
        wire.push(last.x, last.y, last.z, pt.x, pt.y, pt.z);
        last = pt;
      }
    }
    prevTop = top;
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: "#14151a" })));

  // ── a vending machine glowing by the road, and a bus stop ──
  const placeBy = (i: number, off: number) => {
    const p = pts[i];
    const nx = pts[i + 1];
    const tx = nx.x - p.x;
    const tz = nx.z - p.z;
    const l = Math.hypot(tx, tz) || 1;
    const x = p.x - (tz / l) * off;
    const z = p.z + (tx / l) * off;
    return { x, z, y: height(x, z), yaw: Math.atan2(tz / l, -tx / l) * 0 + Math.atan2(-(x - p.x), -(z - p.z)) };
  };
  {
    const v = placeBy(leadCount + 60, WIDE / 2 + 2.5);
    const front = canvasTexture(8, 16, (g) => {
      g.fillStyle = "#e8eef2";
      g.fillRect(0, 0, 8, 16);
      const cans = ["#c8302a", "#2c6e9e", "#e2b33a", "#3f8a4a", "#d87a2a", "#1f4f9a"];
      for (let y = 2; y < 9; y += 3) for (let x = 1; x < 7; x += 2) {
        g.fillStyle = cans[(x + y) % cans.length];
        g.fillRect(x, y, 1, 2);
      }
      g.fillStyle = "#2a2a30";
      g.fillRect(1, 11, 6, 3);
    });
    const vm = new THREE.Group();
    vm.position.set(v.x, v.y, v.z);
    vm.rotation.y = v.yaw;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1.85, 0.75), night("#d8dce0", "#2a2e32"));
    body.position.y = 0.92;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.7), new THREE.MeshBasicMaterial({ map: front }));
    face.position.set(0, 0.95, 0.38);
    vm.add(body, face);
    group.add(vm);
    boxes.push({ x0: v.x - 0.7, x1: v.x + 0.7, z0: v.z - 0.7, z1: v.z + 0.7 });
    // the bus stop: a round sign on a post and a little bench
    const b = placeBy(leadCount + 66, WIDE / 2 + 1.6);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), night("#c8ccd0", "#202428"));
    post.position.set(b.x, b.y + 1.1, b.z);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 14).rotateX(Math.PI / 2), night("#d8302a", "#401010"));
    disc.position.set(b.x, b.y + 2.2, b.z);
    disc.rotation.y = b.yaw;
    group.add(post, disc);
    trees.push({ x: b.x, z: b.z, r: 0.15 });
  }

  // ── a small shrine up a slope, through a red torii ──
  {
    const s = placeBy(leadCount + 140, WIDE / 2 + 16);
    const vermilion = night("#c8402a", "#2a0c08");
    const t = new THREE.Group();
    t.position.set(s.x, s.y - 0.1, s.z);
    t.rotation.y = s.yaw;
    for (const k of [-1.3, 1.3]) {
      // legs run on down into the slope
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 5.6, 8), vermilion);
      leg.position.set(k, 0.8, 0);
      t.add(leg);
    }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.28, 0.4), night("#1e1e22", "#08080a"));
    kasagi.position.y = 3.75;
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.2, 0.22), vermilion);
    nuki.position.y = 3.1;
    t.add(kasagi, nuki);
    // the shrine behind it
    const hall = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.8, 2), night("#6a4a30", "#140c08"));
    hall.position.set(0, 1.2, -5);
    // a stone footing under the hall, deep enough for the slope
    const footing = new THREE.Mesh(new THREE.BoxGeometry(3, 4, 2.6), night("#6a665e", "#14130f"));
    footing.position.set(0, -1.7, -5);
    t.add(footing);
    // a little gable roof, ridge running side to side
    const shrineTile = night("#3a4038", "#0a0c0a");
    for (const k of [-1, 1]) {
      const plane = new THREE.Mesh(new THREE.BoxGeometry(3, 0.12, 1.7), shrineTile);
      plane.rotation.x = k * 0.6;
      plane.position.set(0, 2.45, -5 + k * 0.7);
      t.add(plane);
    }
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.3), new THREE.MeshBasicMaterial({ color: "#ffd890" }));
    lantern.position.set(1.4, 1, -3.4);
    t.add(hall, lantern);
    t.traverse((o) => (o.castShadow = true));
    group.add(t);
    t.updateMatrixWorld(true);
    for (const k of [-1.3, 1.3]) {
      const p = new THREE.Vector3(k, 0, 0).applyMatrix4(t.matrixWorld);
      trees.push({ x: p.x, z: p.z, r: 0.25 });
    }
  }

  // ── the expressway carries on west over the fields, on pillars clear of the road ──
  const hwConcrete = night("#8a8a90", "#1a1a1e");
  const hwUnder = night("#4a4a52", "#101014");
  const HW_END = -360;
  const deck = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    group.add(m);
  };
  // (the town builds the deck as far as its own edge; this goes the rest of the way)
  deck(HW_END, -105, highway.y - 0.9, highway.y, highway.z - highway.half, highway.z + highway.half, hwUnder);
  for (const k of [-1, 1]) deck(HW_END, -105, highway.y, highway.y + 1.1, highway.z + k * highway.half - 0.25, highway.z + k * highway.half + 0.25, hwConcrete);
  for (let x = Math.floor(start.x / 14) * 14 - 14; x > HW_END; x -= 14) {
    if (edge(x, highway.z) < 4) continue;
    const g = height(x, highway.z);
    const tall = highway.y - 0.9 - g + 0.5;
    deck(x - 0.65, x + 0.65, g - 0.5, g - 0.5 + tall, highway.z - 0.65, highway.z + 0.65, hwConcrete);
    deck(x - 0.8, x + 0.8, highway.y - 1.55, highway.y - 0.85, highway.z - highway.half * 0.8, highway.z + highway.half * 0.8, hwConcrete);
    boxes.push({ x0: x - 0.75, x1: x + 0.75, z0: highway.z - 0.75, z1: highway.z + 0.75 });
  }

  // ── far mountains, and a moon ──
  const far = night("#1e2636", "#121826");
  const mr = rng(31337);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const d = 210 + mr() * 70;
    const x = C.x + Math.cos(a) * d;
    const z = C.z + Math.sin(a) * d;
    // not over the town
    if (x > start.x - 20) continue;
    const m = new THREE.Mesh(new THREE.ConeGeometry(40 + mr() * 50, 40 + mr() * 50, 6), far);
    m.position.set(x, 10, z);
    m.rotation.y = mr() * 3;
    group.add(m);
  }
  // the sun just gone down in the west: a soft glow on the skyline
  const glowTex = canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,214,150,1)");
    r.addColorStop(0.25, "rgba(255,160,100,0.55)");
    r.addColorStop(1, "rgba(255,120,90,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  glowTex.magFilter = THREE.LinearFilter;
  glowTex.minFilter = THREE.LinearFilter;
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, fog: false, depthWrite: false, transparent: true }));
  moon.position.set(-520, 12, 60);
  moon.scale.set(260, 130, 1);
  group.add(moon);

  // ── fewer draw calls: everything static and plain is baked into world space
  // and merged by material. (the terrain and road keep their vertex colours and
  // the instanced woods, paddies and posts stay instanced.) none of it casts
  // shadows: the shadow light only covers the café.
  group.updateMatrixWorld(true);
  const plain: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !o.geometry.getAttribute("color") && !o.userData.keep) plain.push(o);
  });
  const statics = new THREE.Group();
  for (const m of plain) {
    m.geometry = m.geometry.clone().applyMatrix4(m.matrixWorld);
    m.removeFromParent();
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    m.scale.set(1, 1, 1);
    m.updateMatrix();
    m.castShadow = false;
    statics.add(m);
  }
  mergeChildren(statics);
  group.add(statics);
  group.traverse((o) => (o.castShadow = false));

  const contains = (x: number, z: number) => x < start.x - 0.5 && x > X0 && z > Z0 && z < Z1;
  return { group, height, onRoad, contains, trees, boxes, update: () => {} };
}
