import * as THREE from "three";

// the café: one room, 13 x 9 m, front window onto a wet street at +z,
// counter along the back wall, tables between. all geometry is procedural.

export const ROOM = { x0: -6.5, x1: 6.5, z0: -4.5, z1: 4.5, h: 3.2 };
export const DOOR = { x0: -0.7, x1: 0.7 };

export type Rect = { x0: number; z0: number; x1: number; z1: number };

export type Seat = {
  id: number;
  label: string;
  x: number;
  z: number;
  yaw: number;
  height: number;
  // where they stand before climbing on
  stand: THREE.Vector2;
  // the table surface in front of them, for props
  desk: THREE.Vector3;
  pick: THREE.Mesh;
};

export type Room = {
  group: THREE.Group;
  seats: Seat[];
  obstacles: Rect[];
  entrance: THREE.Vector2;
  barista: THREE.Vector3;
  update: (time: number, eye: THREE.Vector3) => void;
};

const WOOD = "#5a3a22";
const WOOD_DARK = "#3a2414";
const WOOD_LIGHT = "#8a5f3a";
const PLASTER = "#c9b89a";
const IRON = "#22252b";
const LAMP = "#ffb468";

function lambert(color: string, extra: THREE.MeshLambertMaterialParameters = {}) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
}

function pixelTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildRoom(): Room {
  const group = new THREE.Group();
  const seats: Seat[] = [];
  const obstacles: Rect[] = [];
  const animated: ((time: number) => void)[] = [];
  const hangers: THREE.Object3D[] = [];
  const rand = rng(7);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadows = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadows;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // a box by its floor footprint and height range
  const slab = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, mat: THREE.Material, shadows = true) =>
    add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, shadows);

  const wood = lambert(WOOD);
  const woodDark = lambert(WOOD_DARK);
  const woodLight = lambert(WOOD_LIGHT);
  const iron = lambert(IRON);

  // ── floor, walls, ceiling ──
  const planks = pixelTexture(
    64,
    64,
    (g) => {
      const r = rng(3);
      for (let i = 0; i < 8; i++) {
        const base = 70 + r() * 22;
        g.fillStyle = `rgb(${base + 26},${base - 4},${base - 34})`;
        g.fillRect(i * 8, 0, 8, 64);
        g.fillStyle = "rgba(20,10,4,0.55)";
        g.fillRect(i * 8, 0, 1, 64);
        const cut = Math.floor(r() * 64);
        g.fillRect(i * 8, cut, 8, 1);
        for (let k = 0; k < 6; k++) {
          g.fillStyle = `rgba(30,16,6,${0.1 + r() * 0.15})`;
          g.fillRect(i * 8 + 1 + Math.floor(r() * 6), Math.floor(r() * 64), 1, 3 + Math.floor(r() * 8));
        }
      }
    },
    [(ROOM.x1 - ROOM.x0) / 1.6, (ROOM.z1 - ROOM.z0) / 1.6],
  );
  const floor = add(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: planks }), 0, 0, 0, false);
  floor.receiveShadow = true;

  const plaster = lambert(PLASTER);
  const wain = lambert(WOOD_DARK);
  const WAIN = 1.0;
  // back and side walls: dark wainscot below, plaster above
  const wall = (x0: number, x1: number, z0: number, z1: number) => {
    slab(x0, x1, z0, z1, 0, WAIN, wain, false);
    slab(x0, x1, z0, z1, WAIN, ROOM.h, plaster, false);
    slab(x0, x1, z0, z1, WAIN - 0.04, WAIN + 0.04, woodLight, false);
  };
  const T = 0.12;
  // back wall with a kitchen doorway at x 3.6..4.8
  wall(ROOM.x0, 3.6, ROOM.z0 - T, ROOM.z0);
  wall(4.8, ROOM.x1, ROOM.z0 - T, ROOM.z0);
  slab(3.6, 4.8, ROOM.z0 - T, ROOM.z0, 2.3, ROOM.h, plaster, false);
  slab(3.6, 4.8, ROOM.z0 - 1.4, ROOM.z0 - T, 0, ROOM.h, lambert("#1a120c"), false);
  wall(ROOM.x0 - T, ROOM.x0, ROOM.z0, ROOM.z1);
  wall(ROOM.x1, ROOM.x1 + T, ROOM.z0, ROOM.z1);
  obstacles.push({ x0: ROOM.x0 - 1, z0: ROOM.z0 - 1, x1: ROOM.x1 + 1, z1: ROOM.z0 }, { x0: ROOM.x0 - 1, z0: ROOM.z0, x1: ROOM.x0, z1: ROOM.z1 }, { x0: ROOM.x1, z0: ROOM.z0, x1: ROOM.x1 + 1, z1: ROOM.z1 });

  // front wall: low sill, big windows with a shoji-like grid, the door in the middle
  const SILL = 0.95;
  const HEAD = 2.55;
  const front = (x0: number, x1: number) => {
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, 0, SILL, wain, false);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, HEAD, ROOM.h, plaster, false);
    const glass = new THREE.MeshBasicMaterial({ color: "#5b6c8f", transparent: true, opacity: 0.12, depthWrite: false });
    add(new THREE.PlaneGeometry(x1 - x0, HEAD - SILL), glass, (x0 + x1) / 2, (SILL + HEAD) / 2, ROOM.z1 + 0.06, false);
    // mullions: a post every ~1.2 m, one rail across the top third
    const n = Math.round((x1 - x0) / 1.2);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      slab(x - 0.04, x + 0.04, ROOM.z1, ROOM.z1 + T, SILL, HEAD, woodDark, false);
    }
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, HEAD - 0.5, HEAD - 0.45, woodDark, false);
    slab(x0, x1, ROOM.z1 - 0.02, ROOM.z1 + T + 0.02, SILL - 0.03, SILL + 0.03, woodLight, false);
  };
  front(ROOM.x0, DOOR.x0 - 0.1);
  front(DOOR.x1 + 0.1, ROOM.x1);
  slab(DOOR.x0 - 0.1, DOOR.x0, ROOM.z1, ROOM.z1 + T, 0, ROOM.h, woodDark, false);
  slab(DOOR.x1, DOOR.x1 + 0.1, ROOM.z1, ROOM.z1 + T, 0, ROOM.h, woodDark, false);
  slab(DOOR.x0, DOOR.x1, ROOM.z1, ROOM.z1 + T, 2.3, ROOM.h, plaster, false);
  obstacles.push({ x0: ROOM.x0, z0: ROOM.z1, x1: DOOR.x0, z1: ROOM.z1 + T }, { x0: DOOR.x1, z0: ROOM.z1, x1: ROOM.x1, z1: ROOM.z1 + T });

  // ceiling and exposed beams
  add(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0).rotateX(Math.PI / 2), lambert("#2a1c12"), 0, ROOM.h, 0, false);
  for (let z = ROOM.z0 + 1; z < ROOM.z1; z += 1.5) slab(ROOM.x0, ROOM.x1, z - 0.09, z + 0.09, ROOM.h - 0.22, ROOM.h, woodDark, false);

  // ── seats ──
  const pickGeo = new THREE.BoxGeometry(0.62, 1.3, 0.62).translate(0, 0.65, 0);
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const addSeat = (label: string, x: number, z: number, yaw: number, height: number, deskHeight: number, reach = 0.5) => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const pick = new THREE.Mesh(pickGeo, pickMat);
    pick.position.set(x, 0, z);
    group.add(pick);
    const seat: Seat = {
      id: seats.length,
      label,
      x,
      z,
      yaw,
      height,
      stand: new THREE.Vector2(x - fx * 0.55, z - fz * 0.55),
      desk: new THREE.Vector3(x + fx * reach, deskHeight, z + fz * reach),
      pick,
    };
    pick.userData.seat = seat;
    seats.push(seat);
    return seat;
  };

  const chairGeo = (() => {
    const parts: THREE.BufferGeometry[] = [];
    const b = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    b(0.42, 0.05, 0.42, 0, 0.45, 0);
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) b(0.04, 0.45, 0.04, lx, 0.225, lz);
    // back on the -z side: two posts and a top rail
    b(0.04, 0.5, 0.04, -0.18, 0.72, -0.19);
    b(0.04, 0.5, 0.04, 0.18, 0.72, -0.19);
    b(0.42, 0.1, 0.04, 0, 0.92, -0.19);
    b(0.42, 0.04, 0.03, 0, 0.7, -0.19);
    return merge(parts);
  })();
  const stoolGeo = (() => {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(new THREE.CylinderGeometry(0.19, 0.19, 0.06, 10).translate(0, 0.72, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.CylinderGeometry(0.018, 0.022, 0.72, 5);
      leg.rotateX(0.08).rotateY(a).translate(Math.sin(a) * 0.13, 0.36, Math.cos(a) * 0.13);
      parts.push(leg);
    }
    parts.push(new THREE.TorusGeometry(0.16, 0.012, 4, 10).rotateX(Math.PI / 2).translate(0, 0.28, 0));
    return merge(parts);
  })();
  const chair = (x: number, z: number, yaw: number) => {
    const m = add(chairGeo, wood, x, 0, z);
    m.rotation.y = yaw;
  };
  const stool = (x: number, z: number) => add(stoolGeo, woodDark, x, 0, z);

  const tableGeo = (w: number, d: number, h: number) => {
    const parts = [new THREE.BoxGeometry(w, 0.05, d).translate(0, h, 0)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(new THREE.BoxGeometry(0.05, h, 0.05).translate(sx * (w / 2 - 0.06), h / 2, sz * (d / 2 - 0.06)));
    return merge(parts);
  };

  const TABLE_H = 0.74;
  const tables: { x: number; z: number }[] = [];
  // a table along x with chairs on its two long sides
  const table = (name: string, x: number, z: number, w: number, d: number, perSide: number) => {
    add(tableGeo(w, d, TABLE_H), woodLight, x, 0, z);
    obstacles.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 });
    tables.push({ x, z });
    const off = d / 2 + 0.3;
    for (let i = 0; i < perSide; i++) {
      const cx = perSide === 1 ? x : x - w / 4 + (i * w) / 2;
      chair(cx, z - off, 0);
      addSeat(name, cx, z - off + 0.02, 0, 0.49, TABLE_H + 0.03, 0.42);
      chair(cx, z + off, Math.PI);
      addSeat(name, cx, z + off - 0.02, Math.PI, 0.49, TABLE_H + 0.03, 0.42);
    }
  };
  table("table by the counter", -2.4, -0.5, 1.3, 0.8, 2);
  table("middle table", 0.1, -0.5, 0.7, 0.7, 1);
  table("table by the plants", 2.7, -0.5, 1.3, 0.8, 2);
  table("corner table", -2.4, 1.9, 0.7, 0.7, 1);
  table("table near the door", 2.7, 1.9, 0.7, 0.7, 1);

  // a two-top on the right with chairs facing each other across x
  add(tableGeo(0.7, 0.7, TABLE_H), woodLight, 5.3, 0, -0.4);
  obstacles.push({ x0: 4.95, z0: -0.75, x1: 5.65, z1: -0.05 });
  tables.push({ x: 5.3, z: -0.4 });
  chair(4.65, -0.4, Math.PI / 2);
  addSeat("quiet table", 4.67, -0.4, Math.PI / 2, 0.49, TABLE_H + 0.03, 0.42);
  chair(5.95, -0.4, -Math.PI / 2);
  addSeat("quiet table", 5.93, -0.4, -Math.PI / 2, 0.49, TABLE_H + 0.03, 0.42);

  // long table against the left wall, chairs facing the wall
  slab(ROOM.x0, ROOM.x0 + 0.75, -1.8, 2.4, TABLE_H - 0.03, TABLE_H + 0.02, woodLight);
  for (const z of [-1.75, 2.35]) slab(ROOM.x0 + 0.05, ROOM.x0 + 0.7, z - 0.03, z + 0.03, 0, TABLE_H - 0.03, woodDark);
  obstacles.push({ x0: ROOM.x0, z0: -1.8, x1: ROOM.x0 + 0.75, z1: 2.4 });
  for (const z of [-1.2, -0.15, 0.9, 1.95]) {
    const x = ROOM.x0 + 1.05;
    chair(x, z, -Math.PI / 2);
    addSeat("wall table", x - 0.02, z, -Math.PI / 2, 0.49, TABLE_H + 0.03, 0.45);
  }

  // ── counter along the back, stools in front ──
  const CX0 = -4.6;
  const CX1 = 2.6;
  const CZ0 = -3.6;
  const CZ1 = -3.0;
  slab(CX0, CX1, CZ0, CZ1, 0, 0.95, lambert("#4a2f1b"));
  slab(CX0 - 0.05, CX1 + 0.05, CZ0 - 0.05, CZ1 + 0.08, 0.95, 1.02, woodLight);
  slab(CX0, CX1, CZ1, CZ1 + 0.02, 0.1, 0.9, woodDark);
  obstacles.push({ x0: CX0 - 0.05, z0: CZ0, x1: CX1 + 0.05, z1: CZ1 + 0.08 });
  for (const x of [-4.0, -2.6, -1.2, 0.2, 1.6]) {
    stool(x, -2.55);
    addSeat("counter", x, -2.55, Math.PI, 0.75, 1.05, 0.48);
  }
  // back bar: shelves with cups and bottles
  for (const y of [1.45, 1.95, 2.45]) {
    slab(CX0, CX1, ROOM.z0, ROOM.z0 + 0.3, y - 0.025, y + 0.025, woodLight);
    for (let x = CX0 + 0.2; x < CX1 - 0.1; x += 0.18 + rand() * 0.25) {
      const bottle = rand() < 0.4;
      const hgt = bottle ? 0.26 : 0.1;
      const col = bottle ? ["#2f4a3a", "#5a2a1e", "#c9b27a", "#29324a"][Math.floor(rand() * 4)] : ["#e8e2d4", "#d9c7a8", "#6b8a9a"][Math.floor(rand() * 3)];
      add(new THREE.CylinderGeometry(bottle ? 0.035 : 0.045, bottle ? 0.04 : 0.04, hgt, 6), lambert(col), x, y + 0.025 + hgt / 2, ROOM.z0 + 0.15);
    }
  }
  // espresso machine, grinder and register on the counter
  slab(-0.6, 0.2, -3.55, -3.2, 1.02, 1.45, lambert("#8d9298"));
  slab(-0.55, 0.15, -3.5, -3.25, 1.45, 1.5, lambert("#55595f"));
  add(new THREE.SphereGeometry(0.025, 6, 4), new THREE.MeshBasicMaterial({ color: "#7fd3a0" }), -0.45, 1.38, -3.19, false);
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 8), lambert("#2b2b2e"), 0.45, 1.17, -3.35);
  add(new THREE.ConeGeometry(0.08, 0.14, 8), lambert("#7a6a55", { transparent: true, opacity: 0.8 }), 0.45, 1.38, -3.35);
  slab(1.6, 2.0, -3.5, -3.2, 1.02, 1.22, lambert("#3c3f45"));

  // menu boards above the back bar
  const menu = pixelTexture(96, 32, (g) => {
    g.fillStyle = "#1d211c";
    g.fillRect(0, 0, 96, 32);
    g.fillStyle = "#d8d2bf";
    const r = rng(11);
    for (let row = 0; row < 5; row++) {
      const y = 4 + row * 5;
      g.fillRect(4, y, 10 + Math.floor(r() * 18), 2);
      g.fillRect(80, y, 10, 2);
    }
    g.fillStyle = "#c98b5a";
    g.fillRect(44, 4, 8, 22);
  });
  for (const x of [-3.0, -0.4]) {
    add(new THREE.PlaneGeometry(2.1, 0.7), new THREE.MeshLambertMaterial({ map: menu, emissive: "#ffffff", emissiveMap: menu, emissiveIntensity: 0.15 }), x, 2.85, ROOM.z0 + 0.02, false);
  }

  // ── window bar facing the street ──
  for (const [x0, x1] of [[ROOM.x0 + 0.3, DOOR.x0 - 0.5], [DOOR.x1 + 0.5, ROOM.x1 - 0.3]]) {
    slab(x0, x1, ROOM.z1 - 0.5, ROOM.z1, 1.0, 1.05, woodLight);
    for (const x of [x0 + 0.1, x1 - 0.1]) slab(x - 0.03, x + 0.03, ROOM.z1 - 0.3, ROOM.z1 - 0.2, 0, 1.0, iron);
    obstacles.push({ x0, z0: ROOM.z1 - 0.5, x1, z1: ROOM.z1 });
  }
  for (const x of [-5.4, -3.9, -2.4, 2.4, 3.9, 5.4]) {
    stool(x, 3.5);
    addSeat("window", x, 3.5, 0, 0.75, 1.07, 0.6);
  }

  // ── props on tables ──
  const mugGeo = new THREE.CylinderGeometry(0.04, 0.035, 0.09, 8);
  const mugMats = ["#e8e2d4", "#2f3a4a", "#9a4a32"].map((c) => lambert(c));
  for (const t of tables) {
    if (rand() < 0.6) add(mugGeo, mugMats[Math.floor(rand() * 3)], t.x + (rand() - 0.5) * 0.3, TABLE_H + 0.07, t.z + (rand() - 0.5) * 0.2);
    // small vase with a sprig
    if (rand() < 0.5) {
      add(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 6), lambert("#3e5560"), t.x, TABLE_H + 0.085, t.z);
      add(new THREE.IcosahedronGeometry(0.06, 0), lambert("#3f6b3a"), t.x, TABLE_H + 0.2, t.z);
    }
  }

  // ── plants, umbrella stand ──
  const plant = (x: number, z: number, s: number) => {
    add(new THREE.CylinderGeometry(0.22 * s, 0.17 * s, 0.42 * s, 8), lambert("#3a3632"), x, 0.21 * s, z);
    for (let i = 0; i < 5; i++) {
      const leaf = add(new THREE.IcosahedronGeometry((0.22 + rand() * 0.12) * s, 0), lambert(["#2f5a31", "#3c6e3b", "#284a2c"][i % 3]), x + (rand() - 0.5) * 0.3 * s, (0.6 + i * 0.22) * s, z + (rand() - 0.5) * 0.3 * s);
      leaf.rotation.set(rand() * 3, rand() * 3, 0);
    }
    obstacles.push({ x0: x - 0.25 * s, z0: z - 0.25 * s, x1: x + 0.25 * s, z1: z + 0.25 * s });
  };
  plant(ROOM.x1 - 0.4, -3.9, 1.3);
  plant(ROOM.x1 - 0.45, 1.6, 1.0);
  plant(ROOM.x0 + 0.4, -3.9, 1.1);
  add(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8, 1, true), lambert("#4b4f55", { side: THREE.DoubleSide }), DOOR.x1 + 0.45, 0.25, ROOM.z1 - 0.9);
  for (let i = 0; i < 2; i++) {
    const u = add(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 4), lambert(i ? "#8a2a2a" : "#2a3a5a"), DOOR.x1 + 0.42 + i * 0.06, 0.45, ROOM.z1 - 0.9);
    u.rotation.z = (i ? 1 : -1) * 0.12;
  }
  obstacles.push({ x0: DOOR.x1 + 0.3, z0: ROOM.z1 - 1.05, x1: DOOR.x1 + 0.6, z1: ROOM.z1 - 0.75 });

  // ── lights: red lanterns over the counter, paper shades over the tables ──
  const lanternGeo = new THREE.LatheGeometry(
    [[0.0, -0.24], [0.12, -0.23], [0.19, -0.15], [0.21, 0], [0.19, 0.15], [0.12, 0.23], [0.0, 0.24]].map(([x, y]) => new THREE.Vector2(x, y)),
    12,
  );
  const ribs = pixelTexture(4, 16, (g) => {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 4, 16);
    g.fillStyle = "#8a8a8a";
    for (let y = 1; y < 16; y += 3) g.fillRect(0, y, 4, 1);
  });
  const lantern = (x: number, y: number, z: number, color: string, scale = 1) => {
    // hung from its cord at the ceiling, so the sway pivots there
    const hang = new THREE.Group();
    hang.position.set(x, ROOM.h, z);
    const mat = new THREE.MeshLambertMaterial({ color, map: ribs, emissive: color, emissiveMap: ribs, emissiveIntensity: 0.9 });
    const drop = y - ROOM.h;
    const l = new THREE.Mesh(lanternGeo, mat);
    l.position.y = drop;
    l.scale.setScalar(scale);
    const cap = new THREE.CylinderGeometry(0.1 * scale, 0.1 * scale, 0.05, 8);
    const top = new THREE.Mesh(cap, iron);
    top.position.y = drop + 0.25 * scale;
    const bottom = new THREE.Mesh(cap, iron);
    bottom.position.y = drop - 0.25 * scale;
    const cordLen = -drop - 0.25 * scale;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, cordLen, 3), iron);
    cord.position.y = -cordLen / 2;
    hang.add(l, top, bottom, cord);
    group.add(hang);
    hangers.push(hang);
    const p = rand() * 10;
    animated.push((t) => {
      hang.rotation.z = Math.sin(t * 0.6 + p) * 0.012;
    });
  };
  const light = (x: number, y: number, z: number, intensity: number, distance: number, color = LAMP) => {
    const pl = new THREE.PointLight(color, intensity, distance, 1.6);
    pl.position.set(x, y, z);
    group.add(pl);
  };
  for (const x of [-3.6, -1.2, 1.2]) lantern(x, 2.35, -2.9, "#d8452e");
  light(-2.4, 2.1, -2.6, 5, 7, "#ff9a5c");
  light(0.6, 2.1, -2.6, 5, 7, "#ff9a5c");
  for (const t of tables) {
    lantern(t.x, 2.05, t.z, "#f2dcb4", 0.8);
    light(t.x, 1.75, t.z, 3.2, 5);
  }
  for (const z of [-0.6, 1.4]) lantern(ROOM.x0 + 0.4, 2.0, z, "#f2dcb4", 0.75);
  // small lanterns along the window bar, so the window seats aren't silhouettes
  for (const x of [-4.6, -3.1, 3.1, 4.6]) {
    lantern(x, 2.2, ROOM.z1 - 0.45, "#f2dcb4", 0.6);
    light(x, 1.9, ROOM.z1 - 0.8, 2.4, 4);
  }
  light(ROOM.x0 + 0.6, 1.8, 0.4, 3, 5);

  // one soft shadow-casting light from above, so everyone sits in their own pool
  const spot = new THREE.SpotLight("#ffcf9a", 12, 14, 1.1, 0.8, 1.2);
  spot.position.set(0, ROOM.h - 0.05, 0.2);
  spot.target.position.set(0, 0, 0.2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0008;
  spot.shadow.normalBias = 0.03;
  group.add(spot, spot.target);

  // ── noren: split curtains over the kitchen doorway and the entrance ──
  const norenTex = (crest: boolean) =>
    pixelTexture(32, 48, (g) => {
      g.fillStyle = "#1f2a4a";
      g.fillRect(0, 0, 32, 48);
      g.fillStyle = "#162038";
      for (let y = 0; y < 48; y += 4) g.fillRect(0, y, 32, 1);
      if (crest) {
        // a simple steam-over-cup crest, off-white
        g.fillStyle = "#e9e2d0";
        g.fillRect(9, 26, 14, 9);
        g.fillRect(23, 28, 3, 4);
        g.fillRect(11, 36, 10, 2);
        for (const [x, y] of [[12, 22], [13, 19], [12, 16], [18, 21], [19, 18], [18, 15]]) g.fillRect(x, y, 2, 3);
      }
    });
  const noren = (x0: number, x1: number, yTop: number, len: number, z: number, panels: number, crestAt: number) => {
    const w = (x1 - x0) / panels;
    slab(x0 - 0.05, x1 + 0.05, z - 0.03, z + 0.03, yTop, yTop + 0.05, woodDark, false);
    for (let i = 0; i < panels; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(x0 + w * (i + 0.5), yTop, z);
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.03, len).translate(0, -len / 2, 0),
        new THREE.MeshLambertMaterial({ map: norenTex(i === crestAt), side: THREE.DoubleSide }),
      );
      cloth.castShadow = true;
      pivot.add(cloth);
      group.add(pivot);
      const p = i * 1.7;
      animated.push((t) => {
        pivot.rotation.x = Math.sin(t * 0.9 + p) * 0.03 + Math.sin(t * 2.3 + p) * 0.01;
      });
    }
  };
  noren(3.6, 4.8, 2.28, 0.95, ROOM.z0 + 0.04, 2, 1);
  noren(DOOR.x0, DOOR.x1, 2.28, 0.7, ROOM.z1 + 0.3, 3, 1);

  // ── outside: wet street, far buildings, a lamp and a vending machine ──
  const STREET_Z = ROOM.z1 + 2;
  slab(-30, 30, ROOM.z1 + T, STREET_Z, -0.2, -0.02, lambert("#2a2d33"), false);
  add(new THREE.PlaneGeometry(60, 9).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#121419" }), 0, -0.14, STREET_Z + 4.5, false);
  slab(-30, 30, STREET_Z + 9, STREET_Z + 11, -0.2, 0, lambert("#24272d"), false);
  for (let x = -28; x < 28; x += 4) slab(x, x + 2, STREET_Z + 4.45, STREET_Z + 4.55, -0.139, -0.13, lambert("#5f6370"), false);

  // daytime colour and a lights-only glow map, so only the windows shine
  const facade = (cols: number, floors: number, seed: number, tint: string) => {
    const lit: [number, number, string][] = [];
    const r = rng(seed);
    for (let f = 0; f < floors; f++)
      for (let c = 0; c < cols; c++) if (r() < 0.22) lit.push([c, f, r() < 0.7 ? "#ffcf7a" : "#bfd6ff"]);
    const paint = (glow: boolean) =>
      pixelTexture(cols * 8, floors * 10, (g) => {
        g.fillStyle = glow ? "#000" : tint;
        g.fillRect(0, 0, cols * 8, floors * 10);
        if (!glow) {
          g.fillStyle = "#0c0e13";
          for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) g.fillRect(c * 8 + 2, f * 10 + 3, 4, 5);
        }
        for (const [c, f, col] of lit) {
          g.fillStyle = col;
          g.fillRect(c * 8 + 2, f * 10 + 3, 4, 5);
        }
      });
    return { map: paint(false), glow: paint(true) };
  };
  let bx = -30;
  let seed = 21;
  while (bx < 30) {
    const w = 4 + rng(seed)() * 5;
    const floors = 3 + Math.floor(rng(seed + 1)() * 4);
    const h = floors * 2.8;
    const tex = facade(Math.round(w / 1.2), floors, seed, ["#1b1d24", "#20232b", "#191b20"][seed % 3]);
    add(new THREE.BoxGeometry(w - 0.2, h, 3), new THREE.MeshLambertMaterial({ map: tex.map, emissive: "#ffffff", emissiveMap: tex.glow, emissiveIntensity: 1.1, fog: false }), bx + w / 2, h / 2, STREET_Z + 12.5, false);
    bx += w;
    seed += 3;
  }

  // vending machine across the street, a bright cold box in the rain
  const vend = pixelTexture(16, 32, (g) => {
    g.fillStyle = "#d9e6f2";
    g.fillRect(0, 0, 16, 32);
    const cols = ["#c0392b", "#2c6e9e", "#e2b33a", "#3f8a4a", "#7a4aa0"];
    for (let row = 0; row < 3; row++)
      for (let c = 0; c < 5; c++) {
        g.fillStyle = cols[(c + row * 2) % cols.length];
        g.fillRect(1 + c * 3, 3 + row * 6, 2, 4);
      }
    g.fillStyle = "#1a1e24";
    g.fillRect(2, 24, 12, 5);
  });
  add(new THREE.BoxGeometry(0.9, 1.8, 0.7), new THREE.MeshBasicMaterial({ map: vend }), 2.6, 0.9, STREET_Z + 10.2, false);
  light(2.6, 1.2, STREET_Z + 9.3, 6, 6, "#bcd4ff");

  const streetLamp = (x: number) => {
    add(new THREE.CylinderGeometry(0.05, 0.07, 4.2, 6), iron, x, 2.1 - 0.02, STREET_Z - 0.4, false);
    add(new THREE.BoxGeometry(0.5, 0.08, 0.2), iron, x, 4.15, STREET_Z - 0.2, false);
    add(new THREE.BoxGeometry(0.3, 0.05, 0.14), new THREE.MeshBasicMaterial({ color: "#d9f0e4" }), x, 4.1, STREET_Z - 0.05, false);
    light(x, 3.9, STREET_Z + 0.4, 14, 11, "#9fd9bf");
  };
  streetLamp(-5.5);
  streetLamp(8);

  // puddle glints on the road under the lights
  const glintTex = pixelTexture(16, 64, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.9)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(3, 0, 10, 64);
  });
  const glint = (x: number, z: number, color: string, len: number) => {
    const m = new THREE.MeshBasicMaterial({ map: glintTex, color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    add(new THREE.PlaneGeometry(0.7, len).rotateX(-Math.PI / 2), m, x, -0.125, z, false);
  };
  glint(-5.5, STREET_Z + 2.8, "#9fd9bf", 4.5);
  glint(8, STREET_Z + 2.8, "#9fd9bf", 4.5);
  glint(2.6, STREET_Z + 6.5, "#bcd4ff", 4);

  return {
    group,
    seats,
    obstacles,
    entrance: new THREE.Vector2(0, ROOM.z1 + 1.2),
    barista: new THREE.Vector3(-1.4, 0, -4.05),
    update: (time, eye) => {
      animated.forEach((f) => f(time));
      // lanterns right in front of the lens just get in the way
      for (const h of hangers) h.visible = Math.hypot(h.position.x - eye.x, h.position.z - eye.z) > 1.3 || eye.y < 1.6;
    },
  };
}

// merge simple non-indexed-compatible geometries into one
function merge(parts: THREE.BufferGeometry[]) {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let count = 0;
  for (const p of flat) count += p.getAttribute("position").count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  let o = 0;
  for (const p of flat) {
    const pp = p.getAttribute("position");
    const pn = p.getAttribute("normal");
    for (let i = 0; i < pp.count; i++) {
      pos.set([pp.getX(i), pp.getY(i), pp.getZ(i)], (o + i) * 3);
      nor.set([pn.getX(i), pn.getY(i), pn.getZ(i)], (o + i) * 3);
    }
    o += pp.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return g;
}
