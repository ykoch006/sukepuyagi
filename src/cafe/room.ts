import * as THREE from "three";
import { mergeChildren } from "./batch";
import { skyTexture } from "./sky";

// the café: a 13 x 9 m main room with a reading alcove set into the back wall,
// a bay pushing out of the right wall, and a back garden through a glass door.
// front window onto a wet street at +z. all geometry is procedural.

// how high the barista stands behind the counter
export const BARISTA_STEP = 0.45;
export type Surface = { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
export type Machine = { kind: "coffee" | "vending"; x: number; z: number };
export const ROOM = { x0: -6.5, x1: 6.5, z0: -4.5, z1: 4.5, h: 5.6 };
// the alcove keeps a low ceiling of its own, snug under the tall room
const LOW = 2.75;
// the street front keeps its eave at a person's scale, with high windows above
const EAVE_Y = 3.2;
// where the pale plaster stops and the smoked tone above begins
const RAIL = 2.95;
// the main beams' underside and top; the camera stays well below them and the duct
const BEAM = { y0: ROOM.h - 0.52, y1: ROOM.h - 0.18 };
const CAM_TOP = ROOM.h - 1.4;
export const DOOR = { x0: -0.7, x1: 0.7 };
const ALCOVE = { x0: -6.5, x1: -3.4, z0: -5.7 };
// kitchen doorway right at the end of the counter; the rest of the back wall
// to the right is glass, with the garden door in the middle of it
const KITCHEN = { x0: 1.95, x1: 2.85 };
const GARDEN = { x0: 3.0, x1: 12, z0: -11, z1: -4.62 };
// outside: a coin car park beside the café, and a loop of roads round the block across the lane
const LOT = { x0: 14.6, x1: 30, z0: -4.3 };
// past the lane the roads open up: two lanes each way, a pavement either side
const SIDE = 1.6;
const ROAD = 10;
const WIDE = ROAD + 2 * SIDE;
const TOWN = { x0: -27.5 - WIDE, x1: 33.5 + WIDE, z1: 41.5 + WIDE, westIn: -27.5, eastIn: 33.5, backIn: 41.5 };
const GDOOR = { x0: 4.35, x1: 5.15 };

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
  // the walkable extent, and the spaces the camera may move within
  navBounds: Rect;
  cameraBoxes: THREE.Box3[];
  // where rain falls besides the street: the garden
  garden: Rect;
  entrance: THREE.Vector2;
  barista: THREE.Vector3;
  // machines you can get a drink from, and where you stand to use them
  machines: Machine[];
  // painted at run time (see boards.ts): each table's notebook by table name,
  // the pegboard of notes and the record shelf, and where to stand to use them
  notebooks: Map<string, Surface>;
  pegboard: Surface;
  shelf: Surface;
  notesSpot: { x: number; z: number };
  // the pegboard and record shelf, to click on from anywhere
  boardPicks: THREE.Object3D[];
  // the tatami room's mural wall: what it's painted on, the mesh to click, and
  // a spot by the tatami room to count as near it
  mural: Surface;
  muralPick: THREE.Object3D;
  muralSpot: { x: number; z: number };
  update: (time: number, eye: THREE.Vector3) => void;
  // send a car down the lane now (for testing)
  sendCar: () => void;
  town: Town;
};
export type Space = { x: number; z: number; yaw: number };
export type Town = {
  // where a car can go, and what it can't go through
  drivable: Rect[];
  solid: Rect[];
  // car park spaces, nose in
  spaces: Space[];
};

// pale oak furniture, cream plaster, grey tile, black steel window frames
const WOOD = "#a89276";
const WOOD_LIGHT = "#c4b294";
const PLASTER = "#e2d9c6";
const IRON = "#1e2024";
const LAMP = "#ffd6a0";

// identical plain materials are shared, so static meshes can be batched per material
const lamberts = new Map<string, THREE.MeshLambertMaterial>();
function lambert(color: string, extra: THREE.MeshLambertMaterialParameters = {}) {
  const plain = Object.values(extra).every((v) => typeof v !== "object");
  const key = color + JSON.stringify(extra);
  if (plain && lamberts.has(key)) return lamberts.get(key)!;
  const m = new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
  if (plain) lamberts.set(key, m);
  return m;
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

// carPass hears when a car starts down the lane: how long it takes, and which way (+1 is +x)
export function buildRoom(carPass: (seconds: number, dir: number) => void = () => {}): Room {
  const group = new THREE.Group();
  const seats: Seat[] = [];
  const obstacles: Rect[] = [];
  const machines: Machine[] = [];
  // surfaces painted at run time: the notebook on each table, the pegboard, the record shelf
  const notebooks = new Map<string, Surface>();
  let muralPick: THREE.Object3D | null = null;
  const surface = (w: number, h: number): Surface => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, texture };
  };
  const notebookAt = (name: string, x: number, z: number, yaw: number) => {
    const nb = new THREE.Group();
    nb.position.set(x, TABLE_H, z);
    nb.rotation.y = yaw;
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.012, 0.21), lambert("#2e3a4e"));
    cover.position.y = 0.006;
    const s = surface(256, 192);
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.1875).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: s.texture, emissive: "#ffffff", emissiveMap: s.texture, emissiveIntensity: 0.15 }));
    page.position.y = 0.0125;
    const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.13, 6).rotateZ(Math.PI / 2), lambert("#c8402a"));
    pen.position.set(0.02, 0.016, 0.12);
    nb.add(cover, page, pen);
    nb.traverse((o) => (o.castShadow = true));
    group.add(nb);
    notebooks.set(name, s);
  };
  // clock hands move, so they live outside the merged room
  const clockGroup = new THREE.Group();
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
  const woodLight = lambert(WOOD_LIGHT);
  const iron = lambert(IRON);

  // ── floor, walls, ceiling ──
  // large grey tiles, four to a texture, each a little different
  const tiles = pixelTexture(
    64,
    64,
    (g) => {
      const r = rng(3);
      g.fillStyle = "#3e3f3e";
      g.fillRect(0, 0, 64, 64);
      for (let ty = 0; ty < 4; ty++)
        for (let tx = 0; tx < 4; tx++) {
          const v = 84 + Math.floor(r() * 12);
          g.fillStyle = `rgb(${v},${v + 1},${v - 2})`;
          g.fillRect(tx * 16 + 1, ty * 16 + 1, 15, 15);
          for (let k = 0; k < 5; k++) {
            g.fillStyle = `rgba(60,60,58,${0.06 + r() * 0.08})`;
            g.fillRect(tx * 16 + 1 + Math.floor(r() * 13), ty * 16 + 1 + Math.floor(r() * 13), 2, 2);
          }
        }
    },
    [(ROOM.x1 - ROOM.x0) / 2.4, (ROOM.z1 - ROOM.z0) / 2.4],
  );
  const floor = add(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tiles }), 0, 0, 0, false);
  floor.receiveShadow = true;

  const plaster = lambert(PLASTER);
  // up in the dark: smoked plaster above the picture rail
  const upperPlaster = lambert("#6e6052");
  const railMat = lambert("#5a4230");
  // plaster walls: a pale skirting board, and above the picture rail a
  // smoked, darker tone so the eye stays down where people sit
  const wall = (x0: number, x1: number, z0: number, z1: number) => {
    slab(x0, x1, z0, z1, 0, RAIL, plaster, false);
    slab(x0, x1, z0, z1, RAIL, ROOM.h, upperPlaster, false);
    slab(x0, x1, z0, z1, 0, 0.1, woodLight, false);
  };
  const T = 0.12;
  const tiledFloor = new THREE.MeshLambertMaterial({ map: tiles });
  const ceilingMat = lambert("#d6cdbb");
  const patch = (x0: number, x1: number, z0: number, z1: number) => {
    add(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), tiledFloor, (x0 + x1) / 2, 0, (z0 + z1) / 2, false);
    add(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(Math.PI / 2), ceilingMat, (x0 + x1) / 2, LOW, (z0 + z1) / 2, false);
  };

  // back wall: open into the reading alcove on the left, kitchen doorway,
  // then glass onto the garden with a door
  wall(ALCOVE.x1, KITCHEN.x0, ROOM.z0 - T, ROOM.z0);
  wall(KITCHEN.x1, GARDEN.x0, ROOM.z0 - T, ROOM.z0);
  slab(ALCOVE.x0, ALCOVE.x1, ROOM.z0 - T, ROOM.z0, LOW, RAIL, plaster, false);
  slab(ALCOVE.x0, ALCOVE.x1, ROOM.z0 - T, ROOM.z0, RAIL, ROOM.h, upperPlaster, false);
  slab(KITCHEN.x0, KITCHEN.x1, ROOM.z0 - T, ROOM.z0, 2.3, RAIL, plaster, false);
  slab(KITCHEN.x0, KITCHEN.x1, ROOM.z0 - T, ROOM.z0, RAIL, ROOM.h, upperPlaster, false);
  // the dark kitchen beyond, stopping short of the garden wall so no faces coincide
  slab(KITCHEN.x0, KITCHEN.x1 + 0.1, ROOM.z0 - 1.4, ROOM.z0 - T, 0, ROOM.h, lambert("#3a332c"), false);
  // the alcove: two walls and its own floor and ceiling
  wall(ALCOVE.x0 - T, ALCOVE.x1 + T, ALCOVE.z0 - T, ALCOVE.z0);
  wall(ALCOVE.x1, ALCOVE.x1 + T, ALCOVE.z0, ROOM.z0);
  wall(ALCOVE.x0 - T, ALCOVE.x0, ALCOVE.z0, ROOM.z0);
  patch(ALCOVE.x0, ALCOVE.x1, ALCOVE.z0, ROOM.z0);
  // glass to the garden
  const gardenGlass = new THREE.MeshBasicMaterial({ color: "#a7b4d6", transparent: true, opacity: 0.08, depthWrite: false });
  for (const [x0, x1] of [[GARDEN.x0, GDOOR.x0], [GDOOR.x1, ROOM.x1]]) add(new THREE.PlaneGeometry(x1 - x0, 2.6), gardenGlass, (x0 + x1) / 2, 1.4, ROOM.z0 - T / 2, false);
  for (const x of [GARDEN.x0, (GARDEN.x0 + GDOOR.x0) / 2, GDOOR.x0, GDOOR.x1, (GDOOR.x1 + ROOM.x1) / 2, ROOM.x1]) slab(x - 0.035, x + 0.035, ROOM.z0 - T, ROOM.z0, 0, 2.7, iron, false);
  slab(GARDEN.x0, ROOM.x1, ROOM.z0 - T, ROOM.z0, 2.66, 2.72, iron, false);
  slab(GARDEN.x0, ROOM.x1, ROOM.z0 - T, ROOM.z0, 2.72, RAIL, plaster, false);
  slab(GARDEN.x0, ROOM.x1, ROOM.z0 - T, ROOM.z0, RAIL, ROOM.h, upperPlaster, false);
  slab(GARDEN.x0, GDOOR.x0, ROOM.z0 - T, ROOM.z0, 0, 0.1, iron, false);
  slab(GDOOR.x1, ROOM.x1, ROOM.z0 - T, ROOM.z0, 0, 0.1, iron, false);

  // left wall, and the right wall: one long flat run, kept for the mural
  wall(ROOM.x0 - T, ROOM.x0, ROOM.z0, ROOM.z1);
  wall(ROOM.x1, ROOM.x1 + T, ROOM.z0 - T, ROOM.z1);

  // everything outside the building that isn't the garden or the street is solid
  obstacles.push(
    { x0: -9, z0: -13, x1: ALCOVE.x1, z1: ALCOVE.z0 },
    { x0: ALCOVE.x1, z0: -13, x1: GARDEN.x0, z1: ROOM.z0 },
    { x0: -9, z0: ALCOVE.z0, x1: ROOM.x0, z1: ROOM.z1 },
    { x0: GARDEN.x0, z0: ROOM.z0 - T, x1: GDOOR.x0, z1: ROOM.z0 },
    { x0: GDOOR.x1, z0: ROOM.z0 - T, x1: ROOM.x1, z1: ROOM.z0 },
    { x0: ROOM.x1, z0: ROOM.z0, x1: 14, z1: ROOM.z1 },
  );

  // front wall: low sill, big windows with a shoji-like grid, the door in the middle
  const SILL = 0.95;
  const HEAD = 2.85;
  // high windows under the tall ceiling, kept clear of the name board outside
  const TRANSOM = { y0: 3.55, y1: 4.6, clear: 1.75 };
  // one glass for the whole front, so it all draws at once
  const glass = new THREE.MeshBasicMaterial({ color: "#a7b4d6", transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide });
  // rain on the outside of the glass: beads that sit, grow, and now and then
  // run down leaving a fading trail. a small canvas per pane, redrawn ~12 times a second
  const drips = (x0: number, x1: number) => {
    const W = Math.round((x1 - x0) * 40);
    const H = Math.round((HEAD - SILL) * 40);
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const g = cv.getContext("2d")!;
    const tex = new THREE.CanvasTexture(cv);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.6, side: THREE.DoubleSide });
    add(new THREE.PlaneGeometry(x1 - x0, HEAD - SILL), mat, (x0 + x1) / 2, (SILL + HEAD) / 2, ROOM.z1 + 0.065, false);
    const r = rng(Math.round(x0 * 31 + 900));
    const beads: { x: number; y: number; big: boolean }[] = [];
    const runners: { x: number; y: number; v: number }[] = [];
    for (let i = 0; i < W * H * 0.004; i++) beads.push({ x: Math.floor(r() * W), y: Math.floor(r() * H), big: r() < 0.15 });
    let last = 0;
    animated.push((t) => {
      if (t - last < 0.08) return;
      const dt = Math.min(0.3, t - last);
      last = t;
      // trails fade
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = "rgba(0,0,0,0.08)";
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "source-over";
      // new beads land, the odd big one lets go and runs
      for (let i = 0; i < 6; i++) beads[Math.floor(r() * beads.length)] = { x: Math.floor(r() * W), y: Math.floor(r() * H), big: r() < 0.15 };
      if (r() < dt * 1.4) {
        const b = beads[Math.floor(r() * beads.length)];
        runners.push({ x: b.x, y: b.y, v: 14 + r() * 24 });
      }
      for (const b of beads) {
        g.fillStyle = b.big ? "rgba(214,226,246,0.75)" : "rgba(190,204,232,0.45)";
        g.fillRect(b.x, b.y, 1, b.big ? 2 : 1);
      }
      for (let i = runners.length - 1; i >= 0; i--) {
        const d = runners[i];
        const from = d.y;
        d.y += d.v * dt;
        if (r() < 0.12) d.x += r() < 0.5 ? -1 : 1;
        g.fillStyle = "rgba(200,214,240,0.35)";
        g.fillRect(Math.round(d.x), Math.floor(from), 1, Math.max(1, Math.ceil(d.y - from)));
        g.fillStyle = "rgba(230,238,252,0.9)";
        g.fillRect(Math.round(d.x), Math.floor(d.y), 1, 2);
        if (d.y > H) runners.splice(i, 1);
      }
      tex.needsUpdate = true;
    });
  };

  const front = (x0: number, x1: number) => {
    drips(x0, x1);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, 0, SILL, plaster, false);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, HEAD, RAIL, plaster, false);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, RAIL, TRANSOM.y0, upperPlaster, false);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, TRANSOM.y1, ROOM.h, upperPlaster, false);
    const tx0 = x1 < 0 ? x0 : Math.max(x0, TRANSOM.clear);
    const tx1 = x1 < 0 ? Math.min(x1, -TRANSOM.clear) : x1;
    if (x1 < 0) slab(tx1, x1, ROOM.z1, ROOM.z1 + T, TRANSOM.y0, TRANSOM.y1, upperPlaster, false);
    else slab(x0, tx0, ROOM.z1, ROOM.z1 + T, TRANSOM.y0, TRANSOM.y1, upperPlaster, false);
    add(new THREE.PlaneGeometry(tx1 - tx0, TRANSOM.y1 - TRANSOM.y0), glass, (tx0 + tx1) / 2, (TRANSOM.y0 + TRANSOM.y1) / 2, ROOM.z1 + 0.06, false);
    const tn = Math.max(1, Math.round((tx1 - tx0) / 0.9));
    for (let i = 0; i <= tn; i++) {
      const x = tx0 + ((tx1 - tx0) * i) / tn;
      slab(x - 0.03, x + 0.03, ROOM.z1, ROOM.z1 + T, TRANSOM.y0, TRANSOM.y1, iron, false);
    }
    slab(tx0, tx1, ROOM.z1, ROOM.z1 + T, TRANSOM.y0 - 0.04, TRANSOM.y0, iron, false);
    slab(tx0, tx1, ROOM.z1, ROOM.z1 + T, TRANSOM.y1, TRANSOM.y1 + 0.04, iron, false);
    add(new THREE.PlaneGeometry(x1 - x0, HEAD - SILL), glass, (x0 + x1) / 2, (SILL + HEAD) / 2, ROOM.z1 + 0.06, false);
    // mullions: a post every ~1.2 m, one rail across the top third
    const n = Math.round((x1 - x0) / 1.2);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      slab(x - 0.03, x + 0.03, ROOM.z1, ROOM.z1 + T, SILL, HEAD, iron, false);
    }
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, HEAD - 0.5, HEAD - 0.46, iron, false);
    slab(x0, x1, ROOM.z1, ROOM.z1 + T, HEAD - 0.04, HEAD, iron, false);
    slab(x0, x1, ROOM.z1 - 0.02, ROOM.z1 + T + 0.02, SILL - 0.03, SILL + 0.03, woodLight, false);
  };
  front(ROOM.x0, DOOR.x0 - 0.1);
  front(DOOR.x1 + 0.1, ROOM.x1);
  slab(DOOR.x0 - 0.1, DOOR.x0, ROOM.z1, ROOM.z1 + T, 0, ROOM.h, iron, false);
  slab(DOOR.x1, DOOR.x1 + 0.1, ROOM.z1, ROOM.z1 + T, 0, ROOM.h, iron, false);
  slab(DOOR.x0, DOOR.x1, ROOM.z1, ROOM.z1 + T, 2.3, RAIL, plaster, false);
  slab(DOOR.x0, DOOR.x1, ROOM.z1, ROOM.z1 + T, RAIL, ROOM.h, upperPlaster, false);
  obstacles.push({ x0: ROOM.x0, z0: ROOM.z1, x1: DOOR.x0, z1: ROOM.z1 + T }, { x0: DOOR.x1, z0: ROOM.z1, x1: ROOM.x1, z1: ROOM.z1 + T });

  // ── the café's face to the street: charred-timber cladding below and above
  // the glass, a deep wooden eave with a warm glow under it, a lit name board,
  // paper lanterns at the door, a bench, a planter and a chalkboard out front ──
  {
    const OUT = ROOM.z1 + T;
    const boards = pixelTexture(32, 8, (g) => {
      g.fillStyle = "#2a2622";
      g.fillRect(0, 0, 32, 8);
      for (let x = 0; x < 32; x += 3) {
        g.fillStyle = x % 6 ? "#332e29" : "#24201c";
        g.fillRect(x, 0, 2, 8);
      }
    });
    const clad = (x0: number, x1: number, y0: number, y1: number) => {
      const t = boards.clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set((x1 - x0) / 1.2, (y1 - y0) / 1);
      t.needsUpdate = true;
      slab(x0, x1, OUT, OUT + 0.025, y0, y1, new THREE.MeshLambertMaterial({ map: t }), false);
    };
    for (const [x0, x1] of [[ROOM.x0, DOOR.x0 - 0.1], [DOOR.x1 + 0.1, ROOM.x1]]) {
      clad(x0, x1, 0, SILL - 0.04);
      clad(x0, x1, HEAD, TRANSOM.y0);
      clad(x0, x1, TRANSOM.y1, ROOM.h);
      // beside the name board the timber runs on unbroken
      if (x1 < 0) clad(-TRANSOM.clear, x1, TRANSOM.y0, TRANSOM.y1);
      else clad(x0, TRANSOM.clear, TRANSOM.y0, TRANSOM.y1);
    }
    clad(DOOR.x0 - 0.1, DOOR.x1 + 0.1, 2.3, ROOM.h);
    // a stone step at the door
    slab(DOOR.x0 - 0.25, DOOR.x1 + 0.25, OUT, OUT + 0.45, -0.02, 0.08, lambert("#7a7670"), false);

    // the eave: a deep timber canopy the length of the front, a dark tile edge,
    // and a strip of warm light under it washing down the glass
    const EAVE = 0.95;
    slab(ROOM.x0 - 0.1, ROOM.x1 + 0.1, OUT, OUT + EAVE, EAVE_Y - 0.02, EAVE_Y + 0.1, lambert("#5a4230"));
    slab(ROOM.x0 - 0.15, ROOM.x1 + 0.15, OUT + EAVE - 0.08, OUT + EAVE + 0.04, EAVE_Y + 0.06, EAVE_Y + 0.2, lambert("#2c3038"));
    for (let x = ROOM.x0 + 0.4; x < ROOM.x1; x += 0.8) slab(x - 0.03, x + 0.03, OUT, OUT + EAVE, EAVE_Y - 0.08, EAVE_Y - 0.02, lambert("#4a3424"), false);
    add(new THREE.BoxGeometry(ROOM.x1 - ROOM.x0 - 0.4, 0.02, 0.06), new THREE.MeshBasicMaterial({ color: "#ffd59a" }), 0, EAVE_Y - 0.035, OUT + 0.2, false);

    // the name board over the eave, lit from below
    const name = pixelTexture(160, 28, (g) => {
      g.fillStyle = "#3a2a1e";
      g.fillRect(0, 0, 160, 28);
      g.fillStyle = "#5a4230";
      g.fillRect(0, 0, 160, 2);
      g.fillRect(0, 26, 160, 2);
      g.fillStyle = "#f4e2b8";
      g.font = "bold 15px monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("sukepuyagi", 80, 12);
      g.font = "7px monospace";
      g.fillStyle = "#d8b880";
      g.fillText("coffee · tea · tavli", 80, 22);
    });
    add(new THREE.PlaneGeometry(2.9, 0.52), new THREE.MeshBasicMaterial({ map: name }), 0, EAVE_Y + 0.55, OUT + 0.03, false);
    slab(-1.5, 1.5, OUT, OUT + 0.02, EAVE_Y + 0.27, EAVE_Y + 0.29, lambert("#2a2622"), false);

    // red paper lanterns either side of the door
    const lanternTex = pixelTexture(8, 16, (g) => {
      g.fillStyle = "#c8402a";
      g.fillRect(0, 0, 8, 16);
      g.fillStyle = "#e8603a";
      for (let y = 1; y < 16; y += 3) g.fillRect(0, y, 8, 1);
      g.fillStyle = "#1e1a18";
      g.fillRect(3, 5, 2, 6);
    });
    for (const x of [DOOR.x0 - 0.45, DOOR.x1 + 0.45]) {
      add(new THREE.CylinderGeometry(0.003, 0.003, 0.25, 4), iron, x, EAVE_Y - 0.17, OUT + 0.45, false);
      const l = add(new THREE.SphereGeometry(0.17, 10, 8).scale(1, 1.35, 1), new THREE.MeshBasicMaterial({ map: lanternTex }), x, EAVE_Y - 0.55, OUT + 0.45, false);
      l.rotation.y = 0.6;
      for (const dy of [-0.24, 0.24]) add(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 10), lambert("#1e1a18"), x, EAVE_Y - 0.55 + dy, OUT + 0.45, false);
    }

    // a wooden bench under the right-hand window
    const benchWood = lambert("#7a5a3e");
    slab(1.5, 3.6, OUT + 0.05, OUT + 0.45, 0.42, 0.47, benchWood);
    for (const x of [1.6, 3.5]) slab(x - 0.04, x + 0.04, OUT + 0.08, OUT + 0.42, 0, 0.42, lambert("#4a3424"));
    obstacles.push({ x0: 1.45, x1: 3.65, z0: OUT, z1: OUT + 0.5 });

    // a long planter box of low shrubs and a little pine by the left of the door
    slab(-2.45, -1.15, OUT + 0.02, OUT + 0.42, 0, 0.4, lambert("#5a4230"));
    for (let i = 0; i < 5; i++) {
      const sh = add(new THREE.IcosahedronGeometry(0.17, 0), lambert(i % 2 ? "#4a6e40" : "#3c5e36"), -2.3 + i * 0.26, 0.5, OUT + 0.22, false);
      sh.scale.y = 0.75;
    }
    // (snow sits on top of it)
    slab(-2.4, -1.2, OUT + 0.05, OUT + 0.39, 0.6, 0.63, lambert("#e4e6ee"), false);
    obstacles.push({ x0: -2.5, x1: -1.1, z0: OUT, z1: OUT + 0.47 });

    // the chalkboard sign out on the pavement, turned to catch people walking by
    const chalk = pixelTexture(24, 32, (g) => {
      g.fillStyle = "#1e2420";
      g.fillRect(0, 0, 24, 32);
      g.fillStyle = "#e8e4d8";
      g.font = "6px monospace";
      g.textAlign = "center";
      g.fillText("today", 12, 7);
      g.fillStyle = "#d8b880";
      g.fillText("freddo", 12, 15);
      g.fillStyle = "#c8e0c0";
      g.fillText("matcha", 12, 22);
      g.fillStyle = "#e8a8a0";
      g.fillText("frappé", 12, 29);
    });
    const board = new THREE.Group();
    board.position.set(-1.65, 0, OUT + 1.15);
    board.rotation.y = 0.35;
    for (const k of [-1, 1]) {
      const leaf = new THREE.Group();
      // the tops lean in and meet, the feet splay out
      leaf.rotation.x = -k * 0.1;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.82, 0.03), lambert("#6a4a30"));
      frame.position.set(0, 0.42, 0);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.7), new THREE.MeshBasicMaterial({ map: chalk }));
      face.position.set(0, 0.44, k * 0.017);
      if (k < 0) face.rotation.y = Math.PI;
      leaf.add(frame, face);
      leaf.position.z = k * 0.09;
      board.add(leaf);
    }
    board.traverse((o) => (o.castShadow = true));
    group.add(board);
    obstacles.push({ x0: -1.95, x1: -1.35, z0: OUT + 0.85, z1: OUT + 1.45 });
  }

  // ── the tall main room: the boards of the floor above, joists on heavy
  // beams, and the services run in plain sight under them ──
  {
    const deck = pixelTexture(
      32,
      32,
      (g) => {
        const r = rng(11);
        for (let y = 0; y < 32; y += 4) {
          const v = 52 + Math.floor(r() * 10);
          g.fillStyle = `rgb(${v + 8},${v},${v - 8})`;
          g.fillRect(0, y, 32, 4);
          g.fillStyle = "#2a2320";
          g.fillRect(0, y, 32, 1);
        }
      },
      [(ROOM.x1 - ROOM.x0) / 2, (ROOM.z1 - ROOM.z0) / 2],
    );
    add(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ map: deck }), 0, ROOM.h, 0, false);
    const beamMat = lambert("#4a3a2e");
    // main beams span front to back, off the room's centre line so it doesn't feel mirrored
    for (const x of [-4.4, -1.6, 1.2, 3.9]) {
      slab(x - 0.12, x + 0.12, ROOM.z0, ROOM.z1, BEAM.y0, BEAM.y1, beamMat, false);
      // a short timber corbel under each end where it meets the wall
      for (const [z0, z1] of [[ROOM.z0, ROOM.z0 + 0.35], [ROOM.z1 - 0.35, ROOM.z1]]) slab(x - 0.09, x + 0.09, z0, z1, BEAM.y0 - 0.22, BEAM.y0, beamMat, false);
    }
    // beams along the front and back walls carry the joist ends
    slab(ROOM.x0, ROOM.x1, ROOM.z0, ROOM.z0 + 0.2, BEAM.y0 + 0.1, BEAM.y1, beamMat, false);
    slab(ROOM.x0, ROOM.x1, ROOM.z1 - 0.2, ROOM.z1, BEAM.y0 + 0.1, BEAM.y1, beamMat, false);
    // joists across the beams
    for (let z = ROOM.z0 + 0.45; z < ROOM.z1 - 0.3; z += 0.6) slab(ROOM.x0, ROOM.x1, z - 0.04, z + 0.04, BEAM.y1, ROOM.h, beamMat, false);

    // a round galvanised duct across the back half, hung on straps, with
    // ceiling diffusers, turning up into the floor above at the left
    const galv = lambert("#7e8286");
    const DUCT = { z: -2.6, y: ROOM.h - 0.95, r: 0.18, x0: -3.2, x1: 5.4 };
    add(new THREE.CylinderGeometry(DUCT.r, DUCT.r, DUCT.x1 - DUCT.x0, 12).rotateZ(Math.PI / 2), galv, (DUCT.x0 + DUCT.x1) / 2, DUCT.y, DUCT.z, false);
    for (let x = DUCT.x0 + 0.6; x < DUCT.x1; x += 1.2) {
      add(new THREE.CylinderGeometry(DUCT.r + 0.015, DUCT.r + 0.015, 0.05, 12).rotateZ(Math.PI / 2), galv, x, DUCT.y, DUCT.z, false);
      // the strap up to the joists
      slab(x - 0.01, x + 0.01, DUCT.z - 0.01, DUCT.z + 0.01, DUCT.y + DUCT.r, BEAM.y1, iron, false);
    }
    for (const x of [-0.6, 2.4, 4.8]) {
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), galv, x, DUCT.y - DUCT.r - 0.04, DUCT.z, false);
      add(new THREE.CylinderGeometry(0.14, 0.14, 0.025, 12), galv, x, DUCT.y - DUCT.r - 0.1, DUCT.z, false);
    }
    add(new THREE.SphereGeometry(DUCT.r, 10, 8), galv, DUCT.x0, DUCT.y, DUCT.z, false);
    add(new THREE.SphereGeometry(DUCT.r, 10, 8), galv, DUCT.x1, DUCT.y, DUCT.z, false);
    add(new THREE.CylinderGeometry(DUCT.r, DUCT.r, ROOM.h - DUCT.y, 12), galv, DUCT.x0, (ROOM.h + DUCT.y) / 2, DUCT.z, false);

    // a timber picture rail round the walls at the change of tone
    // (the mural has its own frame where it meets the left wall)
    const rail = (x0: number, x1: number, z0: number, z1: number) => slab(x0, x1, z0, z1, RAIL - 0.03, RAIL + 0.03, railMat, false);
    rail(ROOM.x0, ROOM.x0 + 0.04, ROOM.z0, -2.3);
    rail(ROOM.x0, ROOM.x0 + 0.04, 3.0, ROOM.z1);
    rail(ROOM.x1 - 0.04, ROOM.x1, ROOM.z0, ROOM.z1);
    rail(ALCOVE.x1, KITCHEN.x0, ROOM.z0, ROOM.z0 + 0.04);
    rail(KITCHEN.x1, ROOM.x1, ROOM.z0, ROOM.z0 + 0.04);
    rail(ROOM.x0, ROOM.x1, ROOM.z1 - 0.04, ROOM.z1);
  }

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
  const stool = (x: number, z: number) => add(stoolGeo, wood, x, 0, z);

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
    // the table's notebook: in the middle of a long table, off to one side of a small one
    if (perSide > 1) notebookAt(name, x, z, 0.08);
    else notebookAt(name, x + w / 2 - 0.12, z, Math.PI / 2 - 0.1);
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
  add(tableGeo(0.7, 0.7, TABLE_H), woodLight, 6.2, 0, -0.45);
  obstacles.push({ x0: 5.85, z0: -0.8, x1: 6.55, z1: -0.1 });
  tables.push({ x: 6.2, z: -0.45 });
  notebookAt("quiet table", 6.2, -0.45 + 0.23, 0.1);
  chair(5.55, -0.45, Math.PI / 2);
  addSeat("quiet table", 5.57, -0.45, Math.PI / 2, 0.49, TABLE_H + 0.03, 0.42);
  chair(6.85, -0.45, -Math.PI / 2);
  addSeat("quiet table", 6.83, -0.45, -Math.PI / 2, 0.49, TABLE_H + 0.03, 0.42);

  // ── tatami room along the left wall: raised floor, low tables, cushions,
  // shoji screens closing it off at both ends and part of the open side ──
  const TX0 = ROOM.x0;
  const TX1 = -4.7;
  const TZ0 = -2.3;
  const TZ1 = 3.0;
  const DAIS = 0.25;
  slab(TX0, TX1, TZ0, TZ1, 0, DAIS, lambert("#4a3a2c"));
  const tatami = pixelTexture(
    32,
    64,
    (g) => {
      g.fillStyle = "#a9a271";
      g.fillRect(0, 0, 32, 64);
      g.fillStyle = "#9a9364";
      for (let y = 0; y < 64; y += 2) g.fillRect(0, y, 32, 1);
      // dark cloth borders down the long edges
      g.fillStyle = "#2c3434";
      g.fillRect(0, 0, 2, 64);
      g.fillRect(30, 0, 2, 64);
    },
    [(TX1 - TX0) / 0.9, (TZ1 - TZ0) / 1.8],
  );
  add(new THREE.PlaneGeometry(TX1 - TX0, TZ1 - TZ0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tatami }), (TX0 + TX1) / 2, DAIS + 0.002, (TZ0 + TZ1) / 2, false);
  obstacles.push({ x0: TX0, z0: TZ0, x1: TX1, z1: TZ1 });
  const LOW_H = DAIS + 0.33;
  const cushionMats = ["#2f3d5c", "#7a3e2e"].map((c) => lambert(c));
  for (const [tz, n] of [[-0.95, 0], [1.65, 1]] as const) {
    const tx = -5.75;
    add(tableGeo(0.7, 1.1, 0.33), woodLight, tx, DAIS, tz);
    for (const dz of [-0.28, 0.28]) {
      const z = tz + dz;
      add(new THREE.BoxGeometry(0.46, 0.07, 0.46), cushionMats[n], -5.0, DAIS + 0.035, z);
      const seat = addSeat("tatami room", -5.02, z, -Math.PI / 2, DAIS + 0.08, LOW_H + 0.02, 0.4);
      // step up from the floor at the edge of the dais
      seat.stand.set(-4.35, z);
    }
  }
  // shoji: pale frames, paper with a lattice, faintly lit from inside
  const shojiTex = pixelTexture(24, 48, (g) => {
    g.fillStyle = "#efe7d6";
    g.fillRect(0, 0, 24, 48);
    g.fillStyle = "#b39a78";
    for (let x = 0; x <= 24; x += 8) g.fillRect(Math.min(x, 23), 0, 1, 48);
    for (let y = 0; y <= 48; y += 8) g.fillRect(0, Math.min(y, 47), 24, 1);
  });
  const shojiMat = new THREE.MeshLambertMaterial({ map: shojiTex, emissive: "#ffe8c8", emissiveMap: shojiTex, emissiveIntensity: 0.25, side: THREE.DoubleSide });
  const shoji = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const m = add(new THREE.PlaneGeometry(len, 1.85), shojiMat, (x0 + x1) / 2, DAIS + 0.95, (z0 + z1) / 2, false);
    m.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
    for (const [px, pz] of [[x0, z0], [x1, z1]]) slab(px - 0.03, px + 0.03, pz - 0.03, pz + 0.03, DAIS, DAIS + 1.9, woodLight, false);
    slab(Math.min(x0, x1) - 0.03, Math.max(x0, x1) + 0.03, Math.min(z0, z1) - 0.03, Math.max(z0, z1) + 0.03, DAIS + 1.86, DAIS + 1.92, woodLight, false);
  };
  shoji(TX0, TZ0, TX1, TZ0);
  shoji(TX0, TZ1, TX1, TZ1);

  // ── the mural wall: the tatami room's whole back wall, for everyone to
  // paint on together (the painting itself is drawn at run time) ──
  const muralWall = surface(1060, 590);
  {
    const w = TZ1 - TZ0;
    // the canvas's own shape, whatever the ceiling
    const h = (w * 590) / 1060;
    const m = add(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: muralWall.texture, flatShading: true }), TX0 + 0.012, DAIS + h / 2, (TZ0 + TZ1) / 2, false);
    m.rotation.y = Math.PI / 2;
    muralPick = m;
    // a thin wooden rail along the foot of it
    slab(TX0, TX0 + 0.04, TZ0, TZ1, DAIS, DAIS + 0.06, woodLight, false);
    // and a darker one along its top, where the wall turns to the smoked tone above
    slab(TX0, TX0 + 0.05, TZ0, TZ1, DAIS + h - 0.02, DAIS + h + 0.06, railMat, false);
  }
  shoji(TX1, TZ1 - 0.9, TX1, TZ1);

  // ── reading alcove: a bookshelf along its back wall and a two-top ──
  const shelfX0 = ALCOVE.x0 + 0.2;
  const shelfX1 = ALCOVE.x0 + 1.8;
  const SZ = ALCOVE.z0;
  slab(shelfX0, shelfX1, SZ, SZ + 0.32, 0, 1.75, lambert("#8c7458"));
  const bookCols = ["#6b3a2e", "#2f4a5a", "#c9b27a", "#3e5a40", "#d8d0c0", "#4a3a5a"];
  for (const y of [0.1, 0.52, 0.94, 1.36]) {
    slab(shelfX0, shelfX1, SZ + 0.02, SZ + 0.32, y - 0.02, y, woodLight, false);
    for (let x = shelfX0 + 0.06; x < shelfX1 - 0.08; ) {
      const w = 0.03 + rand() * 0.04;
      const h = 0.24 + rand() * 0.12;
      if (rand() < 0.88) add(new THREE.BoxGeometry(w, h, 0.22), lambert(bookCols[Math.floor(rand() * bookCols.length)]), x + w / 2, y + h / 2, SZ + 0.18, false);
      x += w + 0.005;
    }
  }
  obstacles.push({ x0: shelfX0, z0: SZ, x1: shelfX1, z1: SZ + 0.32 });
  add(tableGeo(0.7, 0.7, TABLE_H), woodLight, -4.9, 0, -3.9);
  obstacles.push({ x0: -5.25, z0: -4.25, x1: -4.55, z1: -3.55 });
  tables.push({ x: -4.9, z: -3.9 });
  chair(-4.9, -4.55, 0);
  addSeat("reading corner", -4.9, -4.53, 0, 0.49, TABLE_H + 0.03, 0.42);
  notebookAt("reading corner", -4.9 + 0.23, -3.9, Math.PI / 2 + 0.1);
  chair(-4.9, -3.25, Math.PI);
  addSeat("reading corner", -4.9, -3.27, Math.PI, 0.49, TABLE_H + 0.03, 0.42);

  // ── quiet nook on the right, behind slatted screens ──
  const slats = (x0: number, x1: number, z: number) => {
    for (let x = x0; x < x1; x += 0.09) slab(x, x + 0.035, z - 0.02, z + 0.02, 0, 2.0, wood, false);
    slab(x0, x1, z - 0.03, z + 0.03, 1.98, 2.04, woodLight, false);
    obstacles.push({ x0, z0: z - 0.03, x1, z1: z + 0.03 });
  };
  slats(4.3, ROOM.x1, -1.7);
  slats(4.3, ROOM.x1, 0.75);

  // ── murals: ink mountains and a red sun over the reading corner,
  // an indigo wave pattern inside the quiet nook ──
  const mountains = pixelTexture(128, 48, (g) => {
    g.fillStyle = "#e9e1cf";
    g.fillRect(0, 0, 128, 48);
    g.fillStyle = "#c4493a";
    g.beginPath();
    g.arc(92, 15, 7, 0, Math.PI * 2);
    g.fill();
    const r = rng(41);
    for (const [base, col, rough] of [[30, "#b9b8b4", 10], [36, "#8e9094", 12], [42, "#55585e", 8]] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, 48);
      let y: number = base;
      for (let x = 0; x <= 128; x += 4) {
        y = Math.max(base - rough, Math.min(base + 4, y + (r() - 0.5) * rough * 0.9));
        g.lineTo(x, y);
      }
      g.lineTo(128, 48);
      g.fill();
    }
    g.fillStyle = "#2a2a2e";
    for (const [x, y] of [[30, 10], [34, 8], [38, 11]]) g.fillRect(x, y, 2, 1);
  });
  const waves = pixelTexture(96, 64, (g) => {
    g.fillStyle = "#e6dcc6";
    g.fillRect(0, 0, 96, 64);
    g.strokeStyle = "#26365e";
    g.lineWidth = 1;
    // overlapping fans of concentric arcs, row after row
    for (let row = 0; row < 7; row++)
      for (let col = -1; col < 8; col++) {
        const cx = col * 14 + (row % 2 ? 7 : 0);
        const cy = 14 + row * 8;
        g.fillStyle = "#e6dcc6";
        g.beginPath();
        g.arc(cx, cy, 7, Math.PI, 0);
        g.fill();
        for (const rad of [7, 5, 3]) {
          g.beginPath();
          g.arc(cx, cy, rad, Math.PI, 0);
          g.stroke();
        }
      }
    g.fillStyle = "#d9a45a";
    g.beginPath();
    g.arc(74, 8, 5, 0, Math.PI * 2);
    g.fill();
  });
  const mural = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, yaw: number) => {
    const m = add(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }), x, y, z, false);
    m.rotation.y = yaw;
    const frame = add(new THREE.PlaneGeometry(w + 0.08, h + 0.08), lambert("#5a4634"), x, y, z, false);
    frame.rotation.y = yaw;
    frame.translateZ(-0.005);
  };
  // (the pegboard has the alcove's back wall; the mountains hang where it used to be)
  mural(mountains, 1.7, 0.64, ROOM.x1 - 0.02, 1.95, -2.94, -Math.PI / 2);
  mural(waves, 1.7, 1.13, ROOM.x1 - 0.02, 1.75, -0.47, -Math.PI / 2);

  // ── counter along the back, stools in front ──
  const CX0 = -2.8;
  const CX1 = 1.8;
  const CZ0 = -3.6;
  const CZ1 = -3.0;
  slab(CX0, CX1, CZ0, CZ1, 0, 0.95, woodLight);
  slab(CX0 - 0.05, CX1 + 0.05, CZ0 - 0.05, CZ1 + 0.08, 0.95, 1.02, lambert("#6e4a30"));
  // vertical slats across the front
  for (let x = CX0 + 0.04; x < CX1; x += 0.07) slab(x, x + 0.035, CZ1, CZ1 + 0.03, 0.06, 0.93, wood, false);
  obstacles.push({ x0: CX0 - 0.05, z0: CZ0, x1: CX1 + 0.05, z1: CZ1 + 0.08 });
  // a raised wooden platform behind the counter for the barista to work from
  slab(CX0, CX1, ROOM.z0, CZ0, 0, BARISTA_STEP - 0.02, wood);
  slab(CX0, CX1, ROOM.z0, CZ0, BARISTA_STEP - 0.02, BARISTA_STEP, woodLight, false);
  for (const x of [-2.2, -0.8, 0.6]) {
    stool(x, -2.55);
    addSeat("counter", x, -2.55, Math.PI, 0.75, 1.05, 0.48);
  }
  // back bar: grey tile splashback, floating shelves with bowls, cups and jars
  const splash = pixelTexture(
    16,
    8,
    (g) => {
      g.fillStyle = "#7b7f80";
      g.fillRect(0, 0, 16, 8);
      g.fillStyle = "#9da2a3";
      g.fillRect(0, 0, 7, 3);
      g.fillRect(8, 0, 7, 3);
      g.fillRect(4, 4, 7, 3);
      g.fillRect(12, 4, 4, 3);
      g.fillRect(0, 4, 3, 3);
    },
    [(CX1 - CX0) / 0.5, 0.8 / 0.25],
  );
  add(new THREE.PlaneGeometry(CX1 - CX0, 0.8), new THREE.MeshLambertMaterial({ map: splash }), (CX0 + CX1) / 2, 1.4, ROOM.z0 + 0.01, false);
  const ceramics = ["#e8e2d4", "#d2c7b4", "#3a3a3c", "#8a9a8c", "#b9a58a"].map((c) => lambert(c));
  for (const y of [1.95, 2.45]) {
    slab(CX0 + 0.3, CX1 - 0.3, ROOM.z0, ROOM.z0 + 0.25, y - 0.025, y + 0.025, woodLight);
    for (let x = CX0 + 0.5; x < CX1 - 0.5; x += 0.25 + rand() * 0.35) {
      const kind = rand();
      const mat = ceramics[Math.floor(rand() * ceramics.length)];
      if (kind < 0.4) add(new THREE.CylinderGeometry(0.09, 0.05, 0.07, 8), mat, x, y + 0.06, ROOM.z0 + 0.13);
      else if (kind < 0.75) add(new THREE.CylinderGeometry(0.04, 0.035, 0.09, 8), mat, x, y + 0.07, ROOM.z0 + 0.13);
      else add(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), lambert("#8a7a5c", { transparent: true, opacity: 0.85 }), x, y + 0.125, ROOM.z0 + 0.13);
    }
  }
  // a small round lamp glowing on the lower shelf
  add(new THREE.SphereGeometry(0.09, 10, 6), new THREE.MeshBasicMaterial({ color: "#ffd88a" }), 1.3, 2.06, ROOM.z0 + 0.13, false);
  // espresso machine, grinder and register on the counter. the machine: a
  // steel body, two group heads with portafilters, a steam wand, a drip tray,
  // pressure gauges, and cups warming on top
  {
    const steel = lambert("#a8adb4");
    const dark = lambert("#2b2b2e");
    // (its working side faces the barista, behind the counter; customers see its back)
    slab(-0.65, 0.25, -3.5, -3.15, 1.02, 1.05, dark);
    slab(-0.62, 0.22, -3.38, -3.1, 1.05, 1.48, steel);
    slab(-0.64, 0.24, -3.39, -3.08, 1.48, 1.51, lambert("#6e7278"));
    // drip tray
    slab(-0.58, 0.18, -3.53, -3.38, 1.05, 1.08, dark);
    // group heads and portafilters with black handles
    for (const x of [-0.38, -0.02]) {
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 10), steel, x, 1.3, -3.42);
      add(new THREE.CylinderGeometry(0.05, 0.04, 0.035, 10), lambert("#7a7e84"), x, 1.255, -3.44);
      slab(x - 0.015, x + 0.015, -3.58, -3.46, 1.24, 1.265, dark);
    }
    // steam wand
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), steel, 0.15, 1.22, -3.42);
    // gauges
    for (const x of [-0.38, -0.02]) add(new THREE.CircleGeometry(0.035, 12).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: "#eae6d8" }), x, 1.42, -3.384, false);
    // cups on top
    for (const x of [-0.5, -0.38, -0.26, 0.05]) add(new THREE.CylinderGeometry(0.03, 0.025, 0.05, 8), lambert("#efe9dc"), x, 1.535, -3.24);
    add(new THREE.SphereGeometry(0.018, 6, 4), new THREE.MeshBasicMaterial({ color: "#7fd3a0" }), -0.55, 1.36, -3.384, false);
  }
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 8), lambert("#2b2b2e"), 0.45, 1.17, -3.35);
  add(new THREE.ConeGeometry(0.08, 0.14, 8), lambert("#7a6a55", { transparent: true, opacity: 0.8 }), 0.45, 1.38, -3.35);
  slab(1.15, 1.55, -3.5, -3.2, 1.02, 1.22, lambert("#3c3f45"));

  // ── a self-serve coffee machine on a cabinet by the garden glass ──
  {
    const X0 = 3.1;
    const X1 = 3.9;
    const Z0 = ROOM.z0;
    const Z1 = ROOM.z0 + 0.5;
    slab(X0, X1, Z0, Z1, 0, 0.82, wood);
    slab(X0 - 0.02, X1 + 0.02, Z0, Z1 + 0.02, 0.82, 0.86, woodLight);
    const black = lambert("#1e1f22");
    slab(3.22, 3.78, Z0 + 0.05, Z1 - 0.05, 0.86, 1.62, black);
    // a lit panel, the cup bay with its spout, the drip grate
    const panel = pixelTexture(16, 12, (g) => {
      g.fillStyle = "#101418";
      g.fillRect(0, 0, 16, 12);
      g.fillStyle = "#6fc8e8";
      g.fillRect(2, 2, 12, 3);
      g.fillStyle = "#e8c27a";
      for (let i = 0; i < 4; i++) g.fillRect(2 + i * 3, 7, 2, 2);
      g.fillStyle = "#e8e6de";
      g.fillRect(2, 10, 12, 1);
    });
    add(new THREE.PlaneGeometry(0.4, 0.3), new THREE.MeshBasicMaterial({ map: panel }), 3.5, 1.42, Z1 - 0.045, false);
    slab(3.33, 3.67, Z1 - 0.12, Z1 - 0.045, 0.9, 1.18, lambert("#0c0c0e"), false);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 8), lambert("#9aa0a6"), 3.5, 1.15, Z1 - 0.09);
    slab(3.33, 3.67, Z1 - 0.14, Z1 - 0.04, 0.86, 0.89, lambert("#6e7278"));
    // a stack of paper cups and a jar of stirrers beside it
    for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.04, 0.032, 0.09, 8), lambert("#e8e2d2"), 3.85 - 0.02, 0.905 + i * 0.03, Z0 + 0.25);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8), lambert("#8a7a5c", { transparent: true, opacity: 0.8 }), 3.16, 0.91, Z0 + 0.3);
    obstacles.push({ x0: X0, x1: X1, z0: Z0, z1: Z1 });
    machines.push({ kind: "coffee", x: 3.5, z: Z1 + 0.55 });
  }

  // ── a drinks vending machine against the right wall by the window ──
  {
    const X1 = ROOM.x1;
    const X0 = X1 - 0.72;
    const Z0 = 2.3;
    const Z1 = 3.25;
    slab(X0, X1, Z0, Z1, 0, 1.86, lambert("#d4d8de"));
    slab(X0 - 0.01, X1, Z0, Z1, 0, 0.1, lambert("#2a2c30"));
    // the front: rows of cans behind glass, lit, the price strip, the slot and the drop
    const front = pixelTexture(24, 48, (g) => {
      g.fillStyle = "#eef3f6";
      g.fillRect(0, 0, 24, 48);
      g.fillStyle = "#1f4f9a";
      g.fillRect(0, 0, 24, 5);
      const cans = ["#1f4f9a", "#c8c8cc", "#c8302a", "#e2b33a", "#3f8a4a", "#d87a2a", "#2b2b2e"];
      for (let row = 0; row < 4; row++) {
        const y = 7 + row * 7;
        for (let i = 0; i < 6; i++) {
          g.fillStyle = cans[(i + row * 2) % cans.length];
          g.fillRect(2 + i * 3.5, y, 2, 4);
        }
        g.fillStyle = "#2a2c30";
        g.fillRect(1, y + 5, 22, 1);
        g.fillStyle = "#e05a4a";
        for (let i = 0; i < 6; i++) g.fillRect(2 + i * 3.5, y + 5, 1, 1);
      }
      g.fillStyle = "#2a2c30";
      g.fillRect(3, 38, 18, 6);
      g.fillStyle = "#c8ccd0";
      g.fillRect(19, 34, 3, 2);
    });
    const face = add(new THREE.PlaneGeometry(Z1 - Z0 - 0.08, 1.7), new THREE.MeshBasicMaterial({ map: front }), X0 - 0.005, 0.95, (Z0 + Z1) / 2, false);
    face.rotation.y = -Math.PI / 2;
    obstacles.push({ x0: X0, x1: X1, z0: Z0, z1: Z1 });
    machines.push({ kind: "vending", x: X0 - 0.55, z: (Z0 + Z1) / 2 });
  }

  // ── the notes corner on the right wall, past the bay: a pegboard of sticky
  // notes people put up, and a floating shelf above with records of what's
  // played lately ──
  const pegboard = surface(200, 400);
  const shelf = surface(480, 64);
  const clickables: THREE.Object3D[] = [];
  {
    // the pegboard: a tall panel at the tatami room's corner, where the shoji
    // was, facing the aisle everyone walks along from the door
    const X = TX1;
    const Z0 = TZ0;
    const Z1 = TZ0 + 0.9;
    const zc = (Z0 + Z1) / 2;
    slab(X - 0.05, X + 0.03, Z0 - 0.03, Z1 + 0.03, DAIS, DAIS + 1.92, lambert("#6a4a30"));
    for (const z of [Z0, Z1]) slab(X - 0.05, X + 0.06, z - 0.035, z + 0.035, 0, DAIS + 1.95, woodLight, false);
    slab(X - 0.05, X + 0.06, Z0 - 0.04, Z1 + 0.04, DAIS + 1.92, DAIS + 1.98, woodLight, false);
    const board = add(new THREE.PlaneGeometry(0.8, 1.6), new THREE.MeshLambertMaterial({ map: pegboard.texture, emissive: "#ffffff", emissiveMap: pegboard.texture, emissiveIntensity: 0.22 }), X + 0.035, DAIS + 1.0, zc, false);
    board.rotation.y = Math.PI / 2;
    clickables.push(board);
    // a little sign on top
    const sign = surface(128, 24);
    {
      const g = sign.canvas.getContext("2d")!;
      g.fillStyle = "#2a1f16";
      g.fillRect(0, 0, 128, 24);
      g.fillStyle = "#f0e2c4";
      g.font = "bold 14px monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("notes", 64, 13);
      sign.texture.needsUpdate = true;
    }
    const s = add(new THREE.PlaneGeometry(0.6, 0.11), new THREE.MeshLambertMaterial({ map: sign.texture, emissive: "#ffffff", emissiveMap: sign.texture, emissiveIntensity: 0.3 }), X + 0.07, DAIS + 2.08, zc, false);
    s.rotation.y = Math.PI / 2;
    clickables.push(s);
  }
  {
    // records played lately, on a shelf over the reading alcove's bookcase
    const Z = ALCOVE.z0 + 0.02;
    const X0 = -6.3;
    const X1 = -3.9;
    const xc = (X0 + X1) / 2;
    slab(X0 - 0.05, X1 + 0.05, Z, Z + 0.24, 2.3, 2.34, lambert("#5a4230"));
    for (const x of [X0 + 0.2, X1 - 0.2]) slab(x - 0.02, x + 0.02, Z, Z + 0.2, 2.2, 2.3, iron, false);
    const recs = add(new THREE.PlaneGeometry(X1 - X0 + 0.1, 0.3), new THREE.MeshLambertMaterial({ map: shelf.texture, transparent: true, emissive: "#ffffff", emissiveMap: shelf.texture, emissiveIntensity: 0.2 }), xc, 2.5, Z + 0.12, false);
    recs.rotation.x = -0.12;
    clickables.push(recs);
  }

  // ── world clocks along the right wall over the vending machine: london in
  // the middle, bigger, with tokyo, new york and athens round it. real time. ──
  {
    const zones: [string, string, number, number][] = [
      // label, time zone, z, size
      ["tokyo", "Asia/Tokyo", 1.05, 0.2],
      ["london", "Europe/London", 1.95, 0.3],
      ["new york", "America/New_York", 2.85, 0.2],
      ["athens", "Europe/Athens", 3.65, 0.2],
    ];
    const X = ROOM.x1 - 0.03;
    const handMat = lambert("#1e1e22");
    const redHand = new THREE.MeshBasicMaterial({ color: "#c8402a" });
    // each zone's offset from utc, in minutes, refreshed once a minute (summer time moves it)
    const offsetOf = (tz: string, now: Date) => {
      const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now);
      const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
      const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
      return Math.round((local - Math.floor(now.getTime() / 60000) * 60000) / 60000);
    };
    const clocks = zones.map(([label, tz, z, r]) => {
      const y = 2.45;
      const face = pixelTexture(48, 48, (g) => {
        g.fillStyle = "#f2ede0";
        g.beginPath();
        g.arc(24, 24, 23, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#2a2622";
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const big = i % 3 === 0;
          g.fillRect(Math.round(24 + Math.sin(a) * 19) - (big ? 1 : 0), Math.round(24 - Math.cos(a) * 19) - (big ? 1 : 0), big ? 3 : 2, big ? 3 : 2);
        }
      });
      const disc = add(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ map: face, transparent: true }), X - 0.012, y, z, false);
      disc.rotation.y = -Math.PI / 2;
      const rim = add(new THREE.TorusGeometry(r, 0.018, 6, 24), lambert("#3a2a1e"), X - 0.012, y, z, false);
      rim.rotation.y = -Math.PI / 2;
      // the name plate under it
      const plate = pixelTexture(48, 10, (g) => {
        g.fillStyle = "#3a2a1e";
        g.fillRect(0, 0, 48, 10);
        g.fillStyle = label === "london" ? "#f4d890" : "#e8e0cc";
        g.font = "7px monospace";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(label, 24, 5.5);
      });
      const tag = add(new THREE.PlaneGeometry(0.42, 0.09), new THREE.MeshBasicMaterial({ map: plate }), X - 0.012, y - r - 0.11, z, false);
      tag.rotation.y = -Math.PI / 2;
      // hands turn about the wall's normal (x), in their own group kept out of the merge
      const hands = new THREE.Group();
      hands.position.set(X - 0.03, y, z);
      const hand = (len: number, w: number, mat: THREE.Material, dx: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.006, len, w).translate(0, len / 2 - len * 0.12, 0), mat);
        const pivot = new THREE.Group();
        pivot.position.x = -dx;
        pivot.add(m);
        hands.add(pivot);
        return pivot;
      };
      const h = hand(r * 0.55, 0.026, handMat, 0);
      const m = hand(r * 0.8, 0.018, handMat, 0.004);
      const sec = hand(r * 0.85, 0.008, redHand, 0.008);
      clockGroup.add(hands);
      return { tz, h, m, sec, off: 0 };
    });
    let lastMin = -1;
    animated.push(() => {
      const now = new Date();
      const min = Math.floor(now.getTime() / 60000);
      if (min !== lastMin) {
        lastMin = min;
        for (const c of clocks) c.off = offsetOf(c.tz, now);
      }
      for (const c of clocks) {
        const t = (now.getTime() / 1000 + c.off * 60) % 86400;
        const hrs = (t / 3600) % 12;
        const mins = (t / 60) % 60;
        const secs = Math.floor(t % 60);
        // facing -x, so a clockwise turn seen from the room is +x rotation
        c.h.rotation.x = (hrs / 12) * Math.PI * 2;
        c.m.rotation.x = (mins / 60) * Math.PI * 2;
        c.sec.rotation.x = (secs / 60) * Math.PI * 2;
      }
    });
  }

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
  for (const x of [-0.5]) {
    add(new THREE.PlaneGeometry(1.5, 0.5), new THREE.MeshLambertMaterial({ map: menu }), x, 2.85, ROOM.z0 + 0.02, false);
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

  // ── rugs under the two big tables ──
  const rugTex = pixelTexture(32, 32, (g) => {
    g.fillStyle = "#2e3a52";
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = "#d9cfb8";
    g.fillRect(1, 1, 30, 1);
    g.fillRect(1, 30, 30, 1);
    g.fillRect(1, 1, 1, 30);
    g.fillRect(30, 1, 1, 30);
    g.fillStyle = "#8a5a44";
    for (let y = 6; y < 28; y += 6)
      for (let x = 6; x < 28; x += 6) {
        g.fillRect(x, y - 1, 1, 3);
        g.fillRect(x - 1, y, 3, 1);
      }
  });
  for (const [x, z] of [[-2.4, -0.5], [2.7, -0.5]]) {
    const rug = add(new THREE.PlaneGeometry(2.2, 2.0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: rugTex, polygonOffset: true, polygonOffsetFactor: -1 }), x, 0.004, z, false);
    rug.receiveShadow = true;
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
  // (in the back corner, clear of the pegboard)
  plant(ROOM.x1 - 0.4, -4.15, 1.1);
  plant(ROOM.x1 - 0.45, 1.6, 1.0);
  plant(-2.2, -4.05, 0.9);
  add(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8, 1, true), lambert("#4b4f55", { side: THREE.DoubleSide }), DOOR.x1 + 0.45, 0.25, ROOM.z1 - 0.9);
  for (let i = 0; i < 2; i++) {
    const u = add(new THREE.CylinderGeometry(0.012, 0.012, 0.85, 4), lambert(i ? "#8a2a2a" : "#2a3a5a"), DOOR.x1 + 0.42 + i * 0.06, 0.45, ROOM.z1 - 0.9);
    u.rotation.z = (i ? 1 : -1) * 0.12;
  }
  obstacles.push({ x0: DOOR.x1 + 0.3, z0: ROOM.z1 - 1.05, x1: DOOR.x1 + 0.6, z1: ROOM.z1 - 0.75 });

  // ── lights: round paper globes on cords ──
  const lanternGeo = new THREE.SphereGeometry(0.26, 12, 8);
  const ribs = pixelTexture(4, 16, (g) => {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 4, 16);
    g.fillStyle = "#d8cfc0";
    for (let y = 1; y < 16; y += 2) g.fillRect(0, y, 4, 1);
  });
  const lantern = (x: number, y: number, z: number, color: string, scale = 1) => {
    // hung from its cord at the ceiling, so the sway pivots there
    const hang = new THREE.Group();
    hang.position.set(x, ROOM.h, z);
    const mat = new THREE.MeshLambertMaterial({ color, map: ribs, emissive: color, emissiveMap: ribs, emissiveIntensity: 0.75 });
    const drop = y - ROOM.h;
    const l = new THREE.Mesh(lanternGeo, mat);
    l.position.y = drop;
    l.scale.setScalar(scale);
    const cordLen = -drop - 0.25 * scale;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, cordLen, 3), iron);
    cord.position.y = -cordLen / 2;
    hang.add(l, cord);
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
  // small black cone pendants over the counter, one per stool
  for (const x of [-2.2, -0.8, 0.6]) {
    const hang = new THREE.Group();
    hang.position.set(x, ROOM.h, -3.0);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.18, 10, 1, true), lambert("#1c1d20", { side: THREE.DoubleSide }));
    shade.position.y = -1.0;
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.09, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffe6b8" }));
    bulb.position.y = -1.08;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.92, 3), iron);
    cord.position.y = -0.46;
    hang.add(shade, bulb, cord);
    group.add(hang);
    hangers.push(hang);
  }
  light(-1.5, 1.9, -2.95, 4, 5, "#ffcf8a");
  light(0.3, 1.9, -2.95, 3.5, 5, "#ffcf8a");
  // a few shared pendants over the floor, not one per table
  for (const [x, z] of [[-1.1, -0.5], [1.4, 0.7], [-1.1, 1.9], [6.2, -0.45]]) {
    lantern(x, 2.25, z, "#f6ead6", 0.8);
    light(x, 1.9, z, 3.6, 6);
  }
  // andon: square paper floor lanterns in the tatami room
  const andonTex = pixelTexture(8, 16, (g) => {
    g.fillStyle = "#f3e6cc";
    g.fillRect(0, 0, 8, 16);
    g.fillStyle = "#5a4634";
    g.fillRect(0, 0, 8, 1);
    g.fillRect(0, 15, 8, 1);
    g.fillRect(0, 0, 1, 16);
    g.fillRect(7, 0, 1, 16);
    g.fillRect(0, 7, 8, 1);
  });
  for (const z of [-1.95, 2.65]) {
    add(new THREE.BoxGeometry(0.26, 0.5, 0.26), new THREE.MeshLambertMaterial({ map: andonTex, emissive: "#ffd9a0", emissiveMap: andonTex, emissiveIntensity: 0.9 }), -6.2, 0.25 + 0.27, z, false);
    light(-6.0, 0.75, z, 2.6, 4.5, "#ffc98a");
  }

  // paper sconces washing up the plaster
  const sconce = (x: number, z: number, yaw: number) => {
    const m = add(new THREE.CylinderGeometry(0.12, 0.12, 0.32, 10, 1, true, 0, Math.PI), new THREE.MeshLambertMaterial({ color: "#f3e6cc", emissive: "#ffd9a0", emissiveIntensity: 0.8, side: THREE.DoubleSide }), x, 1.95, z, false);
    m.rotation.y = yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    light(x + fx * 0.25, 2.1, z + fz * 0.25, 2.2, 4, "#ffcf96");
  };
  sconce(ROOM.x1 - 0.01, 2.6, -Math.PI / 2);
  sconce(ROOM.x1 - 0.01, -1.86, -Math.PI / 2);
  sconce(ALCOVE.x1 - 0.01, -5.1, -Math.PI / 2);

  // a floor lamp with a fabric drum shade in the reading corner
  add(new THREE.CylinderGeometry(0.14, 0.16, 0.03, 10), iron, -3.75, 0.015, -5.35);
  add(new THREE.CylinderGeometry(0.012, 0.012, 1.45, 5), iron, -3.75, 0.74, -5.35);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 12, 1, true), new THREE.MeshLambertMaterial({ color: "#e8c89a", emissive: "#ffb870", emissiveIntensity: 0.55, side: THREE.DoubleSide }), -3.75, 1.55, -5.35, false);
  obstacles.push({ x0: -3.95, z0: -5.55, x1: -3.55, z1: -5.15 });
  // small lanterns along the window bar, so the window seats aren't silhouettes
  for (const x of [-3.9, 3.9]) {
    lantern(x, 2.3, ROOM.z1 - 0.45, "#f6ead6", 0.55);
    light(x, 1.9, ROOM.z1 - 0.8, 3, 5);
  }
  light(-3.8, 1.4, -5.25, 3, 5, "#ffb870");

  // one soft shadow-casting light from above, so everyone sits in their own pool
  const spot = new THREE.SpotLight("#ffe2bd", 10, 14, 1.1, 0.8, 1.2);
  spot.position.set(0, ROOM.h - 0.05, 0.2);
  spot.target.position.set(0, 0, 0.2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0008;
  spot.shadow.normalBias = 0.03;
  group.add(spot, spot.target);

  // ── noren: split curtains over the kitchen doorway and the entrance ──
  // cream canvas with a small ink mark on one panel: a tea whisk or a steaming cup
  const norenTex = (mark: "whisk" | "cup" | null) =>
    pixelTexture(32, 48, (g) => {
      g.fillStyle = "#ebe4d4";
      g.fillRect(0, 0, 32, 48);
      g.fillStyle = "#dfd7c5";
      for (let x = 0; x < 32; x += 3) g.fillRect(x, 0, 1, 48);
      g.fillStyle = "#2a2a2e";
      if (mark === "whisk") {
        g.fillRect(14, 6, 4, 6);
        for (let k = 0; k < 6; k++) g.fillRect(11 + k * 2, 12, 1, 10 - Math.abs(k - 2.5) * 2);
        g.fillRect(11, 22, 11, 1);
      } else if (mark === "cup") {
        g.fillRect(10, 22, 12, 1);
        g.fillRect(10, 23, 1, 7);
        g.fillRect(21, 23, 1, 7);
        g.fillRect(11, 30, 10, 1);
        g.fillRect(22, 24, 3, 1);
        g.fillRect(24, 25, 1, 3);
        g.fillRect(22, 28, 3, 1);
        for (const [x, y] of [[13, 18], [14, 15], [13, 12], [18, 18], [19, 15], [18, 12]]) g.fillRect(x, y, 1, 3);
      }
    });
  const noren = (x0: number, x1: number, yTop: number, len: number, z: number, panels: number, markAt: number, mark: "whisk" | "cup") => {
    const w = (x1 - x0) / panels;
    add(new THREE.CylinderGeometry(0.012, 0.012, x1 - x0 + 0.2, 6).rotateZ(Math.PI / 2), iron, (x0 + x1) / 2, yTop + 0.02, z, false);
    for (let i = 0; i < panels; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(x0 + w * (i + 0.5), yTop, z);
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.03, len).translate(0, -len / 2, 0),
        new THREE.MeshLambertMaterial({ map: norenTex(i === markAt ? mark : null), side: THREE.DoubleSide }),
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
  noren(KITCHEN.x0, KITCHEN.x1, 2.28, 0.8, ROOM.z0 + 0.04, 2, 1, "whisk");
  noren(DOOR.x0, DOOR.x1, 2.28, 0.7, ROOM.z1 + 0.3, 3, 1, "cup");

  // ── back garden: gravel, stepping stones, a maple, a stone lantern,
  // string lights, a bistro table, and a covered smoking corner ──
  const gravel = pixelTexture(
    32,
    32,
    (g) => {
      g.fillStyle = "#6b6a66";
      g.fillRect(0, 0, 32, 32);
      const r = rng(17);
      for (let i = 0; i < 260; i++) {
        const v = 70 + Math.floor(r() * 70);
        g.fillStyle = `rgb(${v},${v},${v - 4})`;
        g.fillRect(Math.floor(r() * 32), Math.floor(r() * 32), 1, 1);
      }
    },
    [(GARDEN.x1 - GARDEN.x0) / 1.2, (GARDEN.z1 - GARDEN.z0) / 1.2],
  );
  // runs a little under the building and up to the side fence, so no gaps show
  const GZ1 = ROOM.z0 + 0.15;
  add(new THREE.PlaneGeometry(GARDEN.x1 - GARDEN.x0, GZ1 - GARDEN.z0).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: gravel }), (GARDEN.x0 + GARDEN.x1) / 2, -0.01, (GARDEN.z0 + GZ1) / 2, false).receiveShadow = true;
  const stone = lambert("#8d8a84");
  for (const [x, z, sz] of [[4.75, -5.1, 0.5], [5.3, -5.75, 0.45], [6.1, -6.2, 0.48], [7.0, -6.4, 0.5], [7.4, -7.1, 0.42], [8.4, -7.9, 0.48], [9.2, -8.6, 0.45], [9.9, -9.2, 0.5]]) {
    const m = add(new THREE.CylinderGeometry(sz / 2, sz / 2, 0.06, 7), stone, x, 0.02, z, false);
    m.rotation.y = x * 3;
    m.scale.z = 0.8;
  }
  // moss mounds
  for (const [x, z, sc] of [[5.4, -9.8, 1], [6.9, -10.4, 0.8], [11.3, -5.4, 0.9], [8.6, -5.3, 0.7]]) {
    const m = add(new THREE.IcosahedronGeometry(0.45 * sc, 0), lambert("#3e5a34"), x, 0.05, z, false);
    m.scale.y = 0.35;
  }

  // bamboo fence round the garden, one instanced mesh of poles
  const fencePoles: [number, number][] = [];
  for (let x = GARDEN.x0 + 0.05; x < GARDEN.x1; x += 0.075) fencePoles.push([x, GARDEN.z0]);
  for (let z = GARDEN.z0; z < ROOM.z0; z += 0.075) fencePoles.push([GARDEN.x1, z]);
  for (let x = ROOM.x1 + 0.2; x < GARDEN.x1; x += 0.075) fencePoles.push([x, ROOM.z0 + 0.05]);
  const fence = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 5).translate(0, 0.95, 0), lambert("#9c8a58"), fencePoles.length);
  const fm = new THREE.Matrix4();
  fencePoles.forEach(([x, z], i) => fence.setMatrixAt(i, fm.makeTranslation(x, 0, z)));
  group.add(fence);
  for (const y of [0.6, 1.5]) {
    slab(GARDEN.x0, GARDEN.x1, GARDEN.z0 + 0.04, GARDEN.z0 + 0.08, y, y + 0.04, lambert("#5a4634"), false);
    slab(GARDEN.x1 - 0.08, GARDEN.x1 - 0.04, GARDEN.z0, ROOM.z0, y, y + 0.04, lambert("#5a4634"), false);
  }
  // the kitchen's outside wall closes the garden on the left
  slab(GARDEN.x0 - 0.12, GARDEN.x0, GARDEN.z0, ROOM.z0 - T - 0.002, 0, ROOM.h - 0.002, plaster, false);
  obstacles.push({ x0: GARDEN.x1 - 0.1, z0: GARDEN.z0 - 2, x1: 14, z1: ROOM.z0 }, { x0: GARDEN.x0, z0: -13, x1: 14, z1: GARDEN.z0 + 0.1 }, { x0: ROOM.x1, z0: ROOM.z0 - 0.1, x1: 14, z1: ROOM.z0 });

  // a red maple in the middle of the garden
  add(new THREE.CylinderGeometry(0.08, 0.13, 1.7, 6), lambert("#4a3428"), 9.6, 0.85, -6.6);
  for (const [dx, dy, dz, r, c] of [
    [0, 2.1, 0, 0.7, "#b8452e"],
    [0.55, 1.8, 0.2, 0.5, "#d0643a"],
    [-0.5, 1.9, -0.2, 0.55, "#8a2f24"],
    [0.1, 2.5, -0.35, 0.45, "#c4552f"],
    [-0.2, 1.6, 0.5, 0.4, "#a33a28"],
  ] as const) {
    const leaf = add(new THREE.IcosahedronGeometry(r, 0), lambert(c), 9.6 + dx, dy, -6.6 + dz);
    leaf.rotation.set(dx * 3, dz * 4, 0);
  }
  obstacles.push({ x0: 9.4, z0: -6.8, x1: 9.8, z1: -6.4 });

  // stone lantern, lit from inside
  const toro = (x: number, z: number) => {
    add(new THREE.CylinderGeometry(0.28, 0.32, 0.12, 6), stone, x, 0.06, z);
    add(new THREE.CylinderGeometry(0.08, 0.1, 0.7, 6), stone, x, 0.47, z);
    add(new THREE.CylinderGeometry(0.22, 0.18, 0.08, 6), stone, x, 0.86, z);
    add(new THREE.BoxGeometry(0.26, 0.24, 0.26), new THREE.MeshLambertMaterial({ color: "#8d8a84", emissive: "#ffb060", emissiveIntensity: 0.6 }), x, 1.02, z);
    add(new THREE.ConeGeometry(0.34, 0.24, 6), stone, x, 1.26, z);
    add(new THREE.SphereGeometry(0.05, 6, 4), stone, x, 1.4, z);
    light(x, 1.05, z + 0.3, 2.6, 5, "#ffb060");
    obstacles.push({ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3 });
  };
  toro(5.9, -9.4);

  // string lights from the house wall to the fence, sagging between
  const bulbMat = new THREE.MeshBasicMaterial({ color: "#ffe2a0" });
  const wireMat = new THREE.LineBasicMaterial({ color: "#1c1d20" });
  const strand = (a: THREE.Vector3, b: THREE.Vector3, sag: number, bulbs: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0)));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
    for (let i = 1; i < bulbs; i++) {
      const t = i / bulbs;
      const p = new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t) - 0.05, 0));
      add(new THREE.SphereGeometry(0.035, 5, 4), bulbMat, p.x, p.y, p.z, false);
    }
    const mid = new THREE.Vector3().lerpVectors(a, b, 0.5);
    light(mid.x, mid.y - sag - 0.2, mid.z, 2.4, 6, "#ffd58a");
  };
  for (const [x, z] of [[GARDEN.x1 - 0.1, -5.6], [GARDEN.x1 - 0.1, -8.4]]) {
    slab(x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, 2.5, lambert("#3a2e24"), false);
  }
  strand(new THREE.Vector3(GARDEN.x0 + 0.05, 2.6, -5.4), new THREE.Vector3(GARDEN.x1 - 0.1, 2.45, -5.6), 0.35, 12);
  strand(new THREE.Vector3(GARDEN.x0 + 0.05, 2.6, -8.0), new THREE.Vector3(GARDEN.x1 - 0.1, 2.45, -8.4), 0.4, 12);

  // canvas sail over the whole garden, high at the house, sagging toward the
  // back fence so the rain runs off there
  const SAIL_HI = 3.1;
  const SAIL_LO = 2.75;
  const sailGeo = new THREE.PlaneGeometry(GARDEN.x1 - GARDEN.x0 - 0.05, GARDEN.z1 - GARDEN.z0 - 0.05, 12, 12).rotateX(-Math.PI / 2);
  const sp = sailGeo.getAttribute("position");
  const halfW = (GARDEN.x1 - GARDEN.x0 - 0.05) / 2;
  const halfD = (GARDEN.z1 - GARDEN.z0 - 0.05) / 2;
  for (let i = 0; i < sp.count; i++) {
    const u = sp.getX(i) / halfW;
    const v = sp.getZ(i) / halfD;
    // v = 1 at the house end, -1 at the back fence
    const slope = SAIL_LO + ((v + 1) / 2) * (SAIL_HI - SAIL_LO);
    const sag = 0.28 * (1 - u * u) * (1 - v * v);
    sp.setY(i, slope - sag);
  }
  sailGeo.computeVertexNormals();
  const sail = add(sailGeo, new THREE.MeshLambertMaterial({ color: "#d9cdb4", side: THREE.DoubleSide }), (GARDEN.x0 + GARDEN.x1) / 2, 0, (GARDEN.z0 + GARDEN.z1) / 2, false);
  sail.receiveShadow = true;
  // tall posts at the far corners holding it up
  for (const [x, z] of [[GARDEN.x1 - 0.1, GARDEN.z0 + 0.1], [GARDEN.x0 + 0.1, GARDEN.z0 + 0.1]]) slab(x - 0.05, x + 0.05, z - 0.05, z + 0.05, 0, SAIL_LO + 0.05, lambert("#3a2e24"), false);

  // built-in bench along the kitchen's garden wall, with little tables in front
  const BX0 = GARDEN.x0;
  const BX1 = GARDEN.x0 + 0.5;
  const BZ0 = -9.7;
  const BZ1 = -5.5;
  slab(BX0, BX1, BZ0, BZ1, 0, 0.41, lambert("#5a4634"));
  slab(BX0 + 0.02, BX1, BZ0 + 0.02, BZ1 - 0.02, 0.41, 0.47, lambert("#3e4a52"));
  slab(BX0, BX0 + 0.1, BZ0, BZ1, 0.47, 0.98, lambert("#5a4634"));
  obstacles.push({ x0: BX0, z0: BZ0, x1: BX1, z1: BZ1 });
  const cushionCols = ["#b8452e", "#c9b27a", "#4a5a6a"];
  [-9.0, -7.6, -6.2].forEach((z, i) => {
    // a back cushion per place, leaning on the backrest
    const c = add(new THREE.BoxGeometry(0.1, 0.36, 0.42), lambert(cushionCols[i]), BX0 + 0.16, 0.68, z, false);
    c.rotation.z = -0.15;
    add(tableGeo(0.55, 0.55, TABLE_H), woodLight, BX1 + 0.5, 0, z);
    obstacles.push({ x0: BX1 + 0.22, z0: z - 0.28, x1: BX1 + 0.78, z1: z + 0.28 });
    tables.push({ x: BX1 + 0.5, z });
    const seat = addSeat("garden bench", BX0 + 0.27, z, Math.PI / 2, 0.49, TABLE_H + 0.03, 0.6);
    // the wall is behind, so step up from the side
    seat.stand.set(BX1 + 0.4, z + 0.62);
  });
  // a warm lamp on the wall over the bench
  add(new THREE.BoxGeometry(0.08, 0.22, 0.16), new THREE.MeshLambertMaterial({ color: "#f3e6cc", emissive: "#ffd9a0", emissiveIntensity: 0.9 }), BX0 + 0.04, 1.85, -7.6, false);
  light(BX0 + 0.4, 1.8, -7.6, 3, 5, "#ffcf96");

  // dark green metal bistro furniture
  const metal = lambert("#2d3a33");
  const bistro = (x: number, z: number) => {
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.03, 12), metal, x, TABLE_H, z);
    add(new THREE.CylinderGeometry(0.025, 0.025, TABLE_H, 5), metal, x, TABLE_H / 2, z);
    add(new THREE.CylinderGeometry(0.2, 0.22, 0.02, 8), metal, x, 0.01, z);
    obstacles.push({ x0: x - 0.33, z0: z - 0.33, x1: x + 0.33, z1: z + 0.33 });
    tables.push({ x, z });
  };
  const gardenChair = (x: number, z: number, yaw: number, label: string) => {
    const m = add(chairGeo, metal, x, 0, z);
    m.rotation.y = yaw;
    addSeat(label, x - Math.sin(yaw) * 0.02, z - Math.cos(yaw) * 0.02, yaw, 0.49, TABLE_H + 0.03, 0.36);
  };
  bistro(7.9, -7.3);
  gardenChair(7.9, -7.95, 0, "garden");
  gardenChair(7.9, -6.65, Math.PI, "garden");

  // smoking corner: a lean-to roof on posts, a bare bulb, an ashtray stand
  const SX = 10.9;
  const SZ2 = -9.9;
  for (const [x, z] of [[SX - 1.0, SZ2 - 1.0], [SX + 1.0, SZ2 - 1.0], [SX - 1.0, SZ2 + 0.9], [SX + 1.0, SZ2 + 0.9]]) {
    slab(x - 0.05, x + 0.05, z - 0.05, z + 0.05, 0, z < SZ2 ? 2.5 : 2.25, lambert("#3a2e24"));
    obstacles.push({ x0: x - 0.08, z0: z - 0.08, x1: x + 0.08, z1: z + 0.08 });
  }
  const roof = add(new THREE.BoxGeometry(2.3, 0.05, 2.2), lambert("#3e4246"), SX, 2.42, SZ2 - 0.05);
  roof.rotation.x = 0.12;
  const bulb = add(new THREE.SphereGeometry(0.06, 6, 4), new THREE.MeshBasicMaterial({ color: "#ffd9a0" }), SX, 2.1, SZ2, false);
  add(new THREE.CylinderGeometry(0.004, 0.004, 0.25, 3), iron, SX, 2.25, SZ2, false);
  bulb.castShadow = false;
  light(SX, 2.0, SZ2, 2.8, 4.5, "#ffc98a");
  bistro(SX - 0.1, SZ2 - 0.05);
  gardenChair(SX - 0.75, SZ2 - 0.05, Math.PI / 2, "smoking area");
  gardenChair(SX - 0.1, SZ2 + 0.6, Math.PI, "smoking area");
  // ashtray stand
  const ash = { x: SX + 0.75, z: SZ2 - 0.7 };
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), iron, ash.x, 0.45, ash.z);
  add(new THREE.CylinderGeometry(0.13, 0.1, 0.08, 8), lambert("#55595f"), ash.x, 0.92, ash.z);
  obstacles.push({ x0: ash.x - 0.15, z0: ash.z - 0.15, x1: ash.x + 0.15, z1: ash.z + 0.15 });
  // a small no-frills sign on the fence: a cigarette and a curl of smoke
  const signTex = pixelTexture(16, 16, (g) => {
    g.fillStyle = "#e6dcc6";
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = "#2a2a2e";
    g.fillRect(3, 11, 9, 2);
    g.fillStyle = "#c4493a";
    g.fillRect(12, 11, 1, 2);
    g.fillStyle = "#8a8a8e";
    for (const [x, y] of [[13, 9], [12, 7], [13, 5], [12, 3]]) g.fillRect(x, y, 1, 2);
  });
  add(new THREE.PlaneGeometry(0.32, 0.32), new THREE.MeshLambertMaterial({ map: signTex }), SX, 1.55, GARDEN.z0 + 0.1, false);
  // smoke curling up from the ashtray
  const SMOKE = 14;
  const smokePos = new Float32Array(SMOKE * 3);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute("position", new THREE.BufferAttribute(smokePos, 3));
  const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ color: "#b9b6b0", size: 3, sizeAttenuation: false, transparent: true, opacity: 0.35, depthWrite: false }));
  smoke.frustumCulled = false;
  group.add(smoke);
  animated.push((t) => {
    for (let i = 0; i < SMOKE; i++) {
      const k = (t * 0.18 + i / SMOKE) % 1;
      smokePos[i * 3] = ash.x + Math.sin(k * 7 + i) * 0.06 * k + k * 0.1;
      smokePos[i * 3 + 1] = 0.98 + k * 1.1;
      smokePos[i * 3 + 2] = ash.z + Math.cos(k * 5 + i) * 0.05 * k;
    }
    smokeGeo.attributes.position.needsUpdate = true;
  });

  // ── outside: a narrow side street, packed both sides with small buildings ──
  // the lane runs along x in front of the café. the café's own row continues
  // left and right; across the lane is a row of shop-houses with flats above.
  const STREET_Z = ROOM.z1 + 2;
  const LANE = 4.2;
  const FAR_Z = STREET_Z + LANE; // fronts of the opposite row
  const PX = 8; // facade texels per metre
  const GROUND_H = 3.2;
  const FLOOR_H = 2.8;

  // the sky, following the time of day in the uk (see sky.ts)
  const sky = skyTexture;
  add(new THREE.CylinderGeometry(560, 560, 300, 32, 1, true), new THREE.MeshBasicMaterial({ map: sky, fog: false, side: THREE.BackSide }), -120, 120, 40, false);

  // paving outside the café, the lane with white edge lines, gutter covers
  slab(-30, 30, ROOM.z1 + T, STREET_Z, -0.2, -0.02, lambert("#58586a"), false);
  add(new THREE.PlaneGeometry(60, LANE).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#3a3b4c" }), 0, -0.06, STREET_Z + LANE / 2, false);
  const lineMat = lambert("#a9abb4");
  slab(-30, 30, STREET_Z + 0.25, STREET_Z + 0.33, -0.06, -0.05, lineMat, false);
  slab(-30, 30, FAR_Z - 0.45, FAR_Z - 0.37, -0.06, -0.05, lineMat, false);
  const grate = pixelTexture(
    8,
    8,
    (g) => {
      g.fillStyle = "#6a6a70";
      g.fillRect(0, 0, 8, 8);
      g.fillStyle = "#2a2a30";
      for (let x = 1; x < 8; x += 2) g.fillRect(x, 1, 1, 6);
    },
    [120, 1],
  );
  add(new THREE.PlaneGeometry(60, 0.3).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: grate }), 0, -0.055, FAR_Z - 0.17, false);
  add(new THREE.PlaneGeometry(60, 0.24).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: grate }), 0, -0.035, STREET_Z + 0.1, false);

  // pseudo-script for signs: little blocky glyphs, no real words
  const glyph = (g: CanvasRenderingContext2D, x: number, y: number, s: number, r: () => number) => {
    const strokes = 2 + Math.floor(r() * 3);
    for (let i = 0; i < strokes; i++) {
      if (r() < 0.5) g.fillRect(x + Math.floor(r() * 2), y + Math.floor(r() * s), s - Math.floor(r() * 2), 1);
      else g.fillRect(x + Math.floor(r() * s), y + Math.floor(r() * 2), 1, s - Math.floor(r() * 2));
    }
  };

  // a building front, painted once for colour and once as a glow map so only
  // lit windows, shop interiors and signs shine
  type Shop = "izakaya" | "shop" | "shutter" | "door" | "none";
  type Front = { w: number; floors: number; seed: number; wall: string; shop: Shop; siding?: boolean; sign?: string; balcony?: boolean };
  const frontTex = (o: Front) => {
    const h = GROUND_H + o.floors * FLOOR_H;
    const W = Math.round(o.w * PX);
    const H = Math.round(h * PX);
    const r = rng(o.seed);
    type R = { x: number; y: number; w: number; h: number; c: string; glow?: string };
    const rects: R[] = [];
    const glyphs: { x: number; y: number; s: number; c: string; glow: boolean; seed: number }[] = [];
    // upper floors
    for (let f = 0; f < o.floors; f++) {
      const top = H - Math.round(GROUND_H * PX) - (f + 1) * Math.round(FLOOR_H * PX);
      const n = Math.max(1, Math.floor(o.w / 1.7));
      const span = W / n;
      for (let i = 0; i < n; i++) {
        const wx = Math.round(i * span + span / 2 - 5);
        rects.push({ x: wx - 1, y: top + 4, w: 12, h: 13, c: "#2a2a30" });
        const lit = r() < 0.4;
        const col = r() < 0.7 ? "#ffcf7a" : "#c8dcff";
        rects.push({ x: wx, y: top + 5, w: 10, h: 11, c: lit ? col : "#14161c", glow: lit ? col : undefined });
        if (lit) rects.push({ x: wx + 4, y: top + 5, w: 1, h: 11, c: "#3a3028", glow: "#000" });
        if (lit && r() < 0.5) rects.push({ x: wx, y: top + 5, w: 3, h: 11, c: "#b89a70", glow: "#7a5a30" });
      }
      if (o.balcony) {
        rects.push({ x: 2, y: top + 16, w: W - 4, h: 1, c: "#9a9a9e" });
        rects.push({ x: 2, y: top + 19, w: W - 4, h: 1, c: "#9a9a9e" });
        for (let x = 2; x < W - 2; x += 3) rects.push({ x, y: top + 16, w: 1, h: 5, c: "#8a8a8e" });
      }
    }
    // ground floor
    const gTop = H - Math.round(GROUND_H * PX);
    const signY = gTop + 1;
    if (o.shop === "izakaya") {
      rects.push({ x: 0, y: signY, w: W, h: 6, c: "#2a1e18" });
      for (let x = 3; x < W - 6; x += 7) glyphs.push({ x, y: signY + 1, s: 4, c: "#f0d8a8", glow: true, seed: o.seed * 7 + x });
      rects.push({ x: 2, y: gTop + 9, w: W - 4, h: 17, c: "#ffb868", glow: "#e08a40" });
      for (let x = 4; x < W - 4; x += 5) rects.push({ x, y: gTop + 9, w: 1, h: 17, c: "#4a3020", glow: "#000" });
    } else if (o.shop === "shop") {
      rects.push({ x: 0, y: signY, w: W, h: 6, c: o.sign ?? "#e8ecef", glow: "#c8ccd0" });
      for (let x = 3; x < W - 6; x += 7) glyphs.push({ x, y: signY + 1, s: 4, c: "#c0392b", glow: false, seed: o.seed * 7 + x });
      rects.push({ x: 2, y: gTop + 9, w: W - 4, h: 17, c: "#e8f0f4", glow: "#d8e6ee" });
      for (let y = gTop + 12; y < gTop + 25; y += 4)
        for (let x = 4; x < W - 4; x += 2) if (r() < 0.6) rects.push({ x, y, w: 1, h: 2, c: ["#c0392b", "#2c6e9e", "#e2b33a", "#3f8a4a"][Math.floor(r() * 4)] });
    } else if (o.shop === "shutter") {
      rects.push({ x: 1, y: gTop + 6, w: W - 2, h: 20, c: "#7a7c82" });
      for (let y = gTop + 7; y < gTop + 26; y += 2) rects.push({ x: 1, y, w: W - 2, h: 1, c: "#5e6066" });
      if (o.sign) {
        rects.push({ x: 2, y: signY, w: W - 4, h: 5, c: o.sign });
        for (let x = 4; x < W - 7; x += 7) glyphs.push({ x, y: signY + 1, s: 3, c: "#f2efe6", glow: false, seed: o.seed * 5 + x });
      }
    } else if (o.shop === "door") {
      rects.push({ x: Math.round(W / 2 - 4), y: gTop + 8, w: 8, h: 18, c: "#3a2e26" });
      rects.push({ x: Math.round(W / 2 + 5), y: gTop + 8, w: 2, h: 2, c: "#ffd9a0", glow: "#ffd9a0" });
      rects.push({ x: 2, y: gTop + 10, w: Math.round(W / 2 - 8), h: 8, c: "#16181e" });
    }
    const paint = (glow: boolean) =>
      pixelTexture(W, H, (g) => {
        g.fillStyle = glow ? "#000" : o.wall;
        g.fillRect(0, 0, W, H);
        if (!glow) {
          // siding or tile lines, and a little grime
          g.fillStyle = "rgba(0,0,0,0.12)";
          if (o.siding) for (let y = 0; y < H; y += 2) g.fillRect(0, y, W, 1);
          else for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
          for (let i = 0; i < W * H * 0.04; i++) g.fillRect(Math.floor(r() * W), Math.floor(r() * H), 1, 1);
        }
        for (const q of rects) {
          if (glow && !q.glow) continue;
          g.fillStyle = glow ? q.glow! : q.c;
          g.fillRect(q.x, q.y, q.w, q.h);
        }
        for (const q of glyphs) {
          if (glow && !q.glow) continue;
          g.fillStyle = glow ? q.c : q.c;
          glyph(g, q.x, q.y, q.s, rng(q.seed));
        }
      });
    return { map: paint(false), glow: paint(true), h };
  };
  // a building as a plain block with its textured front. dir: which way the front faces
  const facing = { "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 } as const;
  const building = (cx: number, cz: number, depth: number, o: Front, dir: keyof typeof facing, body: string) => {
    const tex = frontTex(o);
    const yaw = facing[dir];
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const wide = dir === "+z" || dir === "-z";
    add(new THREE.BoxGeometry(wide ? o.w : depth, tex.h, wide ? depth : o.w), lambert(body), cx - fx * depth / 2, tex.h / 2, cz - fz * depth / 2, false);
    const front = add(new THREE.PlaneGeometry(o.w, tex.h), new THREE.MeshLambertMaterial({ map: tex.map, emissive: "#ffffff", emissiveMap: tex.glow }), cx + fx * 0.01, tex.h / 2, cz + fz * 0.01, false);
    front.rotation.y = yaw;
    // a thin parapet on top
    add(new THREE.BoxGeometry(wide ? o.w + 0.05 : 0.2, 0.2, wide ? 0.2 : o.w + 0.05), lambert("#3a3a42"), cx + fx * 0.05, tex.h + 0.1, cz + fz * 0.05, false);
    return tex.h;
  };

  const metalGrey = lambert("#8a8c90");
  const acMat = lambert("#b4b2aa");
  const acUnit = (x: number, y: number, z: number, out: number) => {
    add(new THREE.BoxGeometry(0.7, 0.5, 0.28), acMat, x, y, z + out * 0.15, false);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 10).rotateX(Math.PI / 2), lambert("#3a3a40"), x - 0.1, y, z + out * 0.3, false);
    add(new THREE.CylinderGeometry(0.015, 0.015, y, 4), metalGrey, x + 0.3, y / 2, z + out * 0.04, false);
  };

  // ── the opposite row ──
  const opposite: (Front & { x0: number; extra?: "lanterns" | "vsign" | "tank" | "eave" })[] = [];
  const oppPlan: [number, number, Shop, string, boolean, boolean, string?, ("lanterns" | "vsign" | "tank" | "eave")?][] = [
    // width, floors, ground floor, wall, siding, balcony, sign, extra
    [4.2, 2, "shutter", "#6e6a64", true, false, "#3a5a7a"],
    [3.6, 3, "door", "#8a8270", false, true, undefined, "tank"],
    [5.0, 2, "shop", "#7a7a80", true, false, "#e8ecef", "vsign"],
    [3.4, 3, "door", "#5e5a66", false, true],
    [4.4, 2, "shutter", "#6a7078", true, false, "#8a3a2e", "eave"],
    [3.2, 4, "door", "#7e7a72", false, true, undefined, "vsign"],
    // the izakaya, right across from the café door
    [5.6, 2, "izakaya", "#4a3a30", true, false, undefined, "lanterns"],
    [3.8, 3, "shop", "#8c8478", false, true, "#f2e2b0"],
    [4.6, 2, "door", "#5a5650", true, false, undefined, "tank"],
    [3.6, 3, "shutter", "#76726c", false, true],
    [5.0, 2, "izakaya", "#3e3430", true, false],
    [4.0, 3, "door", "#6a6672", false, true, undefined, "vsign"],
    [4.8, 2, "shop", "#7c7a74", true, false, "#d8e8d0"],
    [4.0, 4, "door", "#827a6c", false, true],
  ];
  {
    let x = -27;
    oppPlan.forEach(([w, floors, shop, wall, siding, balcony, sign, extra], i) => {
      opposite.push({ x0: x, w, floors, seed: 101 + i * 13, wall, shop, siding, balcony, sign, extra });
      x += w;
    });
  }
  const vsignTex = (seed: number, bg: string, fg: string) => {
    const t = pixelTexture(6, 24, (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, 6, 24);
      g.fillStyle = fg;
      const r = rng(seed);
      for (let y = 2; y < 21; y += 5) glyph(g, 1, y, 4, r);
    });
    return t;
  };
  const navy = lambert("#24304a", { side: THREE.DoubleSide });
  for (const b of opposite) {
    const cx = b.x0 + b.w / 2;
    const h = building(cx, FAR_Z, 6, b, "-z", "#3c3a44");
    // a small metal eave over most ground floors
    if (b.shop !== "none") {
      const eave = add(new THREE.BoxGeometry(b.w - 0.1, 0.05, 0.7), lambert(b.shop === "izakaya" ? "#3a2e26" : "#4a4c54"), cx, GROUND_H - 0.15, FAR_Z - 0.32, false);
      eave.rotation.x = -0.12;
    }
    // air conditioners hung on the upper floors
    const r = rng(b.seed + 3);
    for (let f = 0; f < b.floors; f++) if (r() < 0.55) acUnit(b.x0 + 0.5 + r() * (b.w - 1), GROUND_H + f * FLOOR_H + 0.35, FAR_Z, -1);
    if (b.extra === "lanterns") {
      // red paper lanterns either side of a navy noren
      for (const lx of [cx - 1.4, cx + 1.4]) {
        const lan = add(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshLambertMaterial({ color: "#c43a2a", emissive: "#ff5a30", emissiveIntensity: 0.85 }), lx, 2.35, FAR_Z - 0.35, false);
        lan.scale.y = 1.35;
        add(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 8), iron, lx, 2.64, FAR_Z - 0.35, false);
        add(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 8), iron, lx, 2.06, FAR_Z - 0.35, false);
      }
      for (let i = 0; i < 3; i++) add(new THREE.PlaneGeometry(0.36, 0.75), navy, cx - 0.4 + i * 0.4, 2.45, FAR_Z - 0.06, false);
      light(cx, 2.3, FAR_Z - 0.9, 3.2, 5, "#ff8a50");
    }
    if (b.extra === "vsign") {
      // a lit vertical signboard sticking out from the corner
      const tex = vsignTex(b.seed, ["#e8e0c8", "#c43a2a", "#2c4a6e"][b.seed % 3], ["#2a2a2e", "#f4ead2", "#f4ead2"][b.seed % 3]);
      const m = new THREE.MeshLambertMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.75 });
      add(new THREE.BoxGeometry(0.12, 2.0, 0.55), m, b.x0 + b.w - 0.3, GROUND_H + 1.4, FAR_Z - 0.35, false);
    }
    if (b.extra === "tank") {
      add(new THREE.CylinderGeometry(0.5, 0.5, 1.1, 10), lambert("#9a968c"), b.x0 + 1, h + 0.75, FAR_Z + 2, false);
      for (const dx of [-0.35, 0.35]) add(new THREE.BoxGeometry(0.06, 0.3, 0.06), metalGrey, b.x0 + 1 + dx, h + 0.15, FAR_Z + 2, false);
    }
    if (b.extra === "eave") {
      // a short tiled roof over the shutter, an old shop
      const roof = add(new THREE.BoxGeometry(b.w + 0.2, 0.1, 1.0), lambert("#3a3e46"), cx, GROUND_H + 0.15, FAR_Z - 0.4, false);
      roof.rotation.x = -0.3;
    }
  }

  // vending machines, a cold bright pair against the opposite row
  const vendTex = (body: string) =>
    pixelTexture(16, 32, (g) => {
      g.fillStyle = body;
      g.fillRect(0, 0, 16, 32);
      g.fillStyle = "#e6eef4";
      g.fillRect(1, 2, 14, 19);
      const cols = ["#c0392b", "#2c6e9e", "#e2b33a", "#3f8a4a", "#7a4aa0"];
      for (let row = 0; row < 3; row++)
        for (let c = 0; c < 5; c++) {
          g.fillStyle = cols[(c + row * 2) % cols.length];
          g.fillRect(2 + c * 3, 3 + row * 6, 2, 4);
        }
      g.fillStyle = "#1a1e24";
      g.fillRect(2, 24, 12, 5);
    });
  add(new THREE.BoxGeometry(0.9, 1.8, 0.7), new THREE.MeshBasicMaterial({ map: vendTex("#d9e6f2") }), 3.0, 0.9, FAR_Z - 0.4, false);
  add(new THREE.BoxGeometry(0.9, 1.8, 0.7), new THREE.MeshBasicMaterial({ map: vendTex("#b8322a") }), 3.95, 0.9, FAR_Z - 0.4, false);
  light(3.5, 1.2, FAR_Z - 1.2, 5, 5.5, "#bcd4ff");

  // potted plants crowding the doorsteps, as on every side street
  const pot = (x: number, z: number, s: number, rot: number) => {
    add(new THREE.CylinderGeometry(0.16 * s, 0.12 * s, 0.3 * s, 7), lambert(["#6e4a36", "#3a3632", "#8a8a84"][Math.floor(rot * 3) % 3]), x, 0.15 * s, z, false);
    const leaf = add(new THREE.IcosahedronGeometry(0.22 * s, 0), lambert(["#2f5a31", "#3c6e3b", "#4a6e34"][Math.floor(rot * 7) % 3]), x, 0.42 * s, z, false);
    leaf.rotation.set(rot * 3, rot * 5, 0);
  };
  for (const [x, s] of [[-9.4, 1], [-8.9, 1.3], [-8.4, 0.8], [-3.0, 1.1], [-2.6, 0.8], [9.6, 1.2], [10.1, 0.9], [10.5, 1.4], [13.2, 1], [-15.1, 1.2]]) pot(x, FAR_Z - 0.35, s, (x * 0.37) % 1 + 0.5);
  for (const [x, s] of [[4.6, 1.2], [5.1, 0.9], [5.55, 1.3]]) {
    pot(x, ROOM.z1 + 0.45, s, (x * 0.61) % 1 + 0.5);
    obstacles.push({ x0: x - 0.25, z0: ROOM.z1 + T, x1: x + 0.25, z1: ROOM.z1 + 0.75 });
  }

  // bicycles parked against the café front: a basket bike and a plain one
  const bike = (x: number, z: number, color: string, basket: boolean) => {
    const frame = lambert(color);
    const wheel = new THREE.TorusGeometry(0.3, 0.02, 4, 12);
    add(wheel, iron, x - 0.5, 0.31, z, false);
    add(wheel.clone(), iron, x + 0.5, 0.31, z, false);
    const tube = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const m = add(new THREE.BoxGeometry(len, 0.035, 0.035), frame, x + (x0 + x1) / 2, (y0 + y1) / 2, z, false);
      m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    };
    tube(-0.5, 0.31, -0.05, 0.36);
    tube(-0.05, 0.36, 0.4, 0.75);
    tube(-0.05, 0.36, -0.15, 0.75);
    tube(-0.15, 0.68, 0.38, 0.68);
    tube(0.4, 0.75, 0.5, 0.31);
    add(new THREE.BoxGeometry(0.22, 0.05, 0.1), lambert("#1e1e22"), x - 0.17, 0.79, z, false);
    add(new THREE.BoxGeometry(0.04, 0.04, 0.5), iron, x + 0.42, 0.86, z, false);
    if (basket) add(new THREE.BoxGeometry(0.28, 0.2, 0.32), lambert("#5a5c60"), x + 0.62, 0.74, z, false);
    obstacles.push({ x0: x - 0.85, z0: z - 0.25, x1: x + 0.85, z1: z + 0.25 });
  };
  bike(-3.4, ROOM.z1 + 0.45, "#6a8a7a", true);
  bike(-5.3, ROOM.z1 + 0.4, "#2a2a30", false);

  // ── the café's own row: neighbours either side, and floors above ──
  const caféRow: [number, number, number, Shop, string, boolean, string?][] = [
    // x0, width, floors, ground, wall, siding, sign
    [-29, 5, 2, "door", "#6e6a62", true],
    [-24, 4.2, 3, "shutter", "#7a7268", false, "#2e5a46"],
    [-19.8, 5.4, 2, "shop", "#6a6a70", true, "#f2e2b0"],
    [-14.4, 3.8, 3, "door", "#827a6c", false],
    [-10.6, 3.98, 2, "izakaya", "#40342e", true],
  ];
  for (const [x0, w, floors, shop, wall, siding, sign] of caféRow) {
    building(x0 + w / 2, ROOM.z1 + T, 6, { w, floors, seed: Math.round(x0 * 7 + 400), wall, shop, siding, sign }, "+z", "#3c3a44");
  }
  building(10.6, ROOM.z1 + T, 3.6, { w: 7.9, floors: 2, seed: 77, wall: "#6a6670", shop: "shop", siding: true, sign: "#e8ecef" }, "+z", "#3c3a44");
  // (east of that is the car park, built with the town further down)
  // the rest of the right neighbour reaches back to the garden fence
  slab(7.9, LOT.x0, -4.3, ROOM.z1 + T - 3.6, 0, 7.6, lambert("#3c3a44"), false);
  slab(ROOM.x1 + T + 0.01, 7.9, 0, ROOM.z1 + T - 0.01, 0, 6.2, lambert("#3c3a44"), false);
  slab(ROOM.x1 + T + 0.01, 7.9, -4.3, 0, 0, 7.6, lambert("#3c3a44"), false);
  // upstairs over the café and its kitchen
  const upper = lambert("#4a4654");
  slab(ROOM.x0 - T, ROOM.x1 + T, ROOM.z0 - T, ROOM.z1 + T, ROOM.h + 0.01, ROOM.h + 3, upper, false);
  slab(ROOM.x0 - T, GARDEN.x0 - 0.12, GARDEN.z0, ROOM.z0 - T, ROOM.h + 0.01, ROOM.h + 3, upper, false);

  // the backs of buildings boxing in the garden: windows, pipes and AC units
  const backH = building((GARDEN.x0 + 16) / 2, GARDEN.z0 - 0.15, 4, { w: 16 - GARDEN.x0, floors: 3, seed: 501, wall: "#5e5a62", shop: "none", siding: true, balcony: true }, "+z", "#3c3a44");
  building(12.15, (GARDEN.z0 - 0.15 - 4.3) / 2, 4, { w: -4.3 - (GARDEN.z0 - 0.15), floors: 2, seed: 502, wall: "#6a645c", shop: "none", siding: false }, "-x", "#3c3a44");
  building((7.9 + 12) / 2, -4.3, 4, { w: 4.1, floors: 2, seed: 503, wall: "#646068", shop: "none", siding: true }, "-z", "#3c3a44");
  for (const [x, y] of [[5.2, 4.0], [9.8, 6.8], [13.4, 4.0]]) acUnit(x, y, GARDEN.z0 - 0.15, 1);
  add(new THREE.CylinderGeometry(0.04, 0.04, backH, 5), metalGrey, 7.6, backH / 2, GARDEN.z0 - 0.1, false);

  // ── utility poles, lamps and the tangle of wires ──
  const wire: number[] = [];
  const sag = (a: THREE.Vector3, b: THREE.Vector3, depth: number) => {
    let prev = a.clone();
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= depth * 4 * t * (1 - t);
      wire.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
      prev = p;
    }
  };
  const concrete = lambert("#8a8884");
  const POLE_H = 8.2;
  const pole = (x: number, z: number, lamp: number) => {
    add(new THREE.CylinderGeometry(0.12, 0.16, POLE_H, 7), concrete, x, POLE_H / 2, z, false);
    add(new THREE.BoxGeometry(1.4, 0.1, 0.1), concrete, x, POLE_H - 0.6, z, false);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.06), lambert("#d8d6d0"), x - 0.6, POLE_H - 0.5, z, false);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.06), lambert("#d8d6d0"), x + 0.6, POLE_H - 0.5, z, false);
    // yellow-and-black guard band at the foot
    add(new THREE.CylinderGeometry(0.165, 0.165, 1.6, 7, 1, true), lambert("#c9a230"), x, 1.0, z, false);
    if (lamp) {
      // a small street lamp on a short arm reaching over the lane
      add(new THREE.BoxGeometry(0.06, 0.06, 0.9), iron, x, 4.6, z + lamp * 0.45, false);
      add(new THREE.BoxGeometry(0.22, 0.08, 0.36), iron, x, 4.55, z + lamp * 0.9, false);
      add(new THREE.BoxGeometry(0.16, 0.02, 0.28), new THREE.MeshBasicMaterial({ color: "#e4f4ea" }), x, 4.5, z + lamp * 0.9, false);
      light(x, 4.3, z + lamp * 1.0, 10, 9, "#b8e6cc");
    }
  };
  const nearPoles = [-21, -8.5, 7.5, 21];
  const farPoles = [-15, 1.0, 14];
  nearPoles.forEach((x) => pole(x, STREET_Z - 0.25, Math.abs(x) < 10 ? 1 : 0));
  farPoles.forEach((x) => pole(x, FAR_Z - 0.25, Math.abs(x) < 3 ? -1 : 0));
  // transformer drum on one pole
  add(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 9), lambert("#9a9a96"), 7.5, 6.4, STREET_Z - 0.55, false);
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const [poles, z] of [[[-30, ...nearPoles, 30], STREET_Z - 0.25], [[-30, ...farPoles, 30], FAR_Z - 0.25]] as const) {
    for (let i = 0; i < poles.length - 1; i++)
      for (const [dy, dz, d] of [[-0.5, -0.6, 0.5], [-0.5, 0.6, 0.55], [-1.2, 0, 0.7], [-2.0, 0.1, 0.9]])
        sag(V3(poles[i], POLE_H + dy, z + dz * 0.15), V3(poles[i + 1], POLE_H + dy, z + dz * 0.15), d);
  }
  // service drops across the lane and into the walls
  for (const [ax, bx, by] of [[-8.5, -11, 5.6], [-8.5, -5, 6.0], [7.5, 5.5, 5.8], [7.5, 10, 5.4], [1.0, 3.5, 5.6], [1.0, -2, 6.2]] as const) {
    const fromNear = nearPoles.includes(ax);
    sag(V3(ax, POLE_H - 1.3, fromNear ? STREET_Z - 0.25 : FAR_Z - 0.25), V3(bx, by, fromNear ? FAR_Z : ROOM.z1 + T), 0.6);
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: "#14151a" })));

  // a little kei van creeping down the lane now and then, lights on
  const car = new THREE.Group();
  const paint = lambert("#d8d6ce");
  const dark = lambert("#1c1e24");
  const carGlass = new THREE.MeshLambertMaterial({ color: "#2a3448", emissive: "#1a2030" });
  const cpart = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    car.add(m);
    return m;
  };
  cpart(new THREE.BoxGeometry(3.3, 0.75, 1.45), paint, 0, 0.62, 0);
  cpart(new THREE.BoxGeometry(2.7, 0.78, 1.4), paint, -0.25, 1.38, 0);
  cpart(new THREE.BoxGeometry(2.6, 0.5, 1.42), carGlass, -0.2, 1.4, 0);
  cpart(new THREE.BoxGeometry(0.06, 0.48, 1.3), carGlass, 1.11, 1.36, 0).rotation.z = -0.25;
  cpart(new THREE.BoxGeometry(3.36, 0.14, 1.48), dark, 0, 0.3, 0);
  for (const [x, z] of [[1.05, 0.62], [1.05, -0.62], [-1.05, 0.62], [-1.05, -0.62]]) cpart(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 10).rotateX(Math.PI / 2), dark, x, 0.26, z);
  const head = new THREE.MeshBasicMaterial({ color: "#fff4dc" });
  const tail = new THREE.MeshBasicMaterial({ color: "#ff3a2a" });
  for (const z of [0.5, -0.5]) {
    cpart(new THREE.BoxGeometry(0.04, 0.14, 0.26), head, 1.66, 0.78, z);
    cpart(new THREE.BoxGeometry(0.04, 0.2, 0.12), tail, -1.66, 0.8, z);
  }
  mergeChildren(car);
  const beam = new THREE.PointLight("#fff1d0", 0, 9, 1.4);
  beam.position.set(3.2, 0.6, 0);
  const rear = new THREE.PointLight("#ff4a30", 0, 3.5, 1.6);
  rear.position.set(-2, 0.8, 0);
  car.add(beam, rear);
  car.visible = false;
  group.add(car);
  const LANE_Z = STREET_Z + LANE / 2;
  const CAR_SPEED = 4.2;
  const CAR_RUN = 36;
  const carRand = rng(33);
  let carStart = 25;
  let carDir = 1;
  let carAnnounced = false;
  let carNow = 0;
  const sendCar = () => {
    if (car.visible) return;
    carStart = carNow;
  };
  animated.push((t) => {
    carNow = t;
    const k = (t - carStart) * CAR_SPEED;
    if (k < 0) return;
    if (!carAnnounced) {
      carAnnounced = true;
      carDir = carRand() < 0.5 ? 1 : -1;
      paint.color.set(["#d8d6ce", "#a8c4b4", "#2a3346", "#c9b48a"][Math.floor(carRand() * 4)]);
      car.rotation.y = carDir > 0 ? 0 : Math.PI;
      // keep left, as in japan: heading +x, the left of the lane is -z
      car.position.z = LANE_Z - carDir * 0.3;
      carPass((2 * CAR_RUN) / CAR_SPEED, carDir);
    }
    if (k > 2 * CAR_RUN) {
      car.visible = false;
      beam.intensity = rear.intensity = 0;
      carAnnounced = false;
      carStart = t + 50 + carRand() * 110;
      return;
    }
    car.visible = true;
    beam.intensity = 7;
    rear.intensity = 1.5;
    car.position.x = carDir * (k - CAR_RUN);
  });

  // puddle glints on the lane under the lights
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
    add(new THREE.PlaneGeometry(0.7, len).rotateX(-Math.PI / 2), m, x, -0.045, z, false);
  };
  glint(-8.5, STREET_Z + 1.6, "#9fd9bf", 2.6);
  glint(7.5, STREET_Z + 1.6, "#9fd9bf", 2.6);
  glint(1.0, STREET_Z + 2.6, "#9fd9bf", 2.4);
  glint(3.5, STREET_Z + 2.6, "#bcd4ff", 2.2);
  glint(-0.4, STREET_Z + 2.4, "#ff9a6a", 2.4);

  // fold every static mesh hung directly on the group into one per material:

  // ── the town: a loop of roads round the block across the lane, and a car park ──
  const asphalt = lambert("#34353f");
  const kerb = lambert("#5a5a66");
  const ground = (x0: number, x1: number, z0: number, z1: number, mat: THREE.Material) =>
    add(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), mat, (x0 + x1) / 2, -0.055, (z0 + z1) / 2, false);
  // the lane carries on past both ends of the row to the wide roads either side
  ground(30, TOWN.x1, STREET_Z, FAR_Z, asphalt);
  ground(TOWN.x0, -30, STREET_Z, FAR_Z, asphalt);
  slab(30, TOWN.x1, ROOM.z1 + T, STREET_Z, -0.2, -0.02, kerb, false);
  slab(TOWN.x0, -30, ROOM.z1 + T, STREET_Z, -0.2, -0.02, kerb, false);
  // the wide roads: asphalt across the lot, raised pavements along both edges
  const eastX = TOWN.eastIn + SIDE + ROAD / 2;
  const westX = TOWN.westIn - SIDE - ROAD / 2;
  const backZ = TOWN.backIn + SIDE + ROAD / 2;
  ground(TOWN.eastIn, TOWN.x1, FAR_Z, TOWN.z1, asphalt);
  ground(TOWN.x0, TOWN.westIn, FAR_Z, TOWN.z1, asphalt);
  ground(TOWN.westIn, TOWN.eastIn, TOWN.backIn, TOWN.z1, asphalt);
  const pave = lambert("#6a6a74");
  slab(TOWN.eastIn, TOWN.eastIn + SIDE, FAR_Z, TOWN.backIn + SIDE, -0.06, 0.1, pave, false);
  slab(TOWN.x1 - SIDE, TOWN.x1, FAR_Z, TOWN.z1, -0.06, 0.1, pave, false);
  slab(TOWN.westIn - SIDE, TOWN.westIn, FAR_Z, TOWN.backIn + SIDE, -0.06, 0.1, pave, false);
  slab(TOWN.x0, TOWN.x0 + SIDE, FAR_Z, TOWN.z1, -0.06, 0.1, pave, false);
  slab(TOWN.westIn - SIDE, TOWN.eastIn + SIDE, TOWN.backIn, TOWN.backIn + SIDE, -0.06, 0.1, pave, false);
  slab(TOWN.x0, TOWN.x1, TOWN.z1 - SIDE, TOWN.z1, -0.06, 0.1, pave, false);
  const white = lambert("#d8d6cc");
  // the wide roads take the drive game's look: pale edges, darker wheel tracks,
  // a lighter middle, shaded across (no painted lines)
  const wideRoad = (along: "x" | "z", c: number, half: number, a0: number, a1: number) => {
    const across = [-1, -0.55, 0, 0.55, 1];
    const shades = ["#c4c9d1", "#6f747d", "#959aa3", "#6f747d", "#c4c9d1"].map((h) => new THREE.Color(h));
    const verts: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const rr = rng(Math.round(c * 13 + a0));
    const steps = Math.ceil((a1 - a0) / 2);
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      for (let j = 0; j < across.length; j++) {
        const o = c + across[j] * half;
        if (along === "z") verts.push(o, -0.045, a);
        else verts.push(a, -0.045, o);
        const k = shades[j].clone().multiplyScalar(0.96 + rr() * 0.06);
        col.push(k.r, k.g, k.b);
      }
      if (i > 0) {
        const s0 = (i - 1) * across.length;
        for (let j = 0; j < across.length - 1; j++) idx.push(s0 + j, s0 + j + 1, s0 + j + across.length, s0 + j + 1, s0 + j + 1 + across.length, s0 + j + across.length);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#14161a", side: THREE.DoubleSide }));
    m.receiveShadow = true;
    // kept out of the merge below, which would drop the colours
    roadsLayer.add(m);
  };
  const roadsLayer = new THREE.Group();
  group.add(roadsLayer);
  wideRoad("z", eastX, ROAD / 2, FAR_Z, TOWN.backIn + SIDE);
  wideRoad("z", westX, ROAD / 2, FAR_Z, TOWN.backIn + SIDE);
  wideRoad("x", backZ, ROAD / 2, TOWN.x0 + SIDE, TOWN.x1 - SIDE);

  // buildings along a stretch of road, in varied widths and heights
  const shops: Shop[] = ["door", "shop", "shutter", "izakaya", "door", "shutter"];
  const walls = ["#6e6a62", "#7a7268", "#6a6a70", "#827a6c", "#5e5a62", "#76726c", "#6a6672", "#7c7a74"];
  let townSeed = 900;
  const row = (from: number, to: number, at: number, dir: "+z" | "-z" | "+x" | "-x", depth = 7) => {
    const r = rng(townSeed++);
    for (let a = from; a < to - 0.5; ) {
      const w = Math.min(to - a, 3.6 + Math.floor(r() * 5) * 0.6);
      const mid = a + w / 2;
      const o: Front = {
        w,
        floors: 1 + Math.floor(r() * 4),
        seed: townSeed++,
        wall: walls[Math.floor(r() * walls.length)],
        shop: shops[Math.floor(r() * shops.length)],
        siding: r() < 0.5,
        balcony: r() < 0.3,
        sign: r() < 0.4 ? ["#f2e2b0", "#d8e8d0", "#6a2e2a", "#2e5a46"][Math.floor(r() * 4)] : undefined,
      };
      if (dir === "+z" || dir === "-z") building(mid, at, depth, o, dir, "#3c3a44");
      else building(at, mid, depth, o, dir, "#3c3a44");
      a += w;
    }
  };
  // inside the loop: the block behind the opposite row
  slab(TOWN.westIn, TOWN.eastIn, FAR_Z + 6, TOWN.backIn, 0, 6.5, lambert("#34323c"), false);
  row(TOWN.westIn, TOWN.eastIn, TOWN.backIn, "+z");
  row(FAR_Z + 6, TOWN.backIn - 7, TOWN.eastIn, "+x", 6);
  row(FAR_Z + 6, TOWN.backIn - 7, TOWN.westIn, "-x", 6);
  // outside the loop
  row(ROOM.z1 + T - 0.01, TOWN.z1 + 6, TOWN.x1, "-x");
  row(ROOM.z1 + T - 0.01, TOWN.z1 + 6, TOWN.x0, "+x");
  row(TOWN.x0 - 7, TOWN.x1 + 7, TOWN.z1, "-z");
  // the ends of the café's own row
  row(TOWN.x0, -29, ROOM.z1 + T, "+z", 8);
  row(LOT.x1, TOWN.x1, ROOM.z1 + T, "+z", 8);
  // a couple more lamps on the corners (glowing heads only: every real light
  // costs something in every material, café included)
  for (const [x, z] of [[TOWN.eastIn + 0.6, 26], [TOWN.westIn - 0.6, 26], [3, TOWN.backIn + 0.6]] as const) {
    add(new THREE.CylinderGeometry(0.1, 0.13, 5, 7), concrete, x, 2.5, z, false);
    add(new THREE.BoxGeometry(0.3, 0.1, 0.3), new THREE.MeshBasicMaterial({ color: "#e4f4ea" }), x, 5, z, false);
  }

  // the car park: asphalt, white bays, a wheel stop in each, a yellow P sign
  const lotZ1 = ROOM.z1 + T;
  ground(LOT.x0, LOT.x1, LOT.z0, lotZ1, lambert("#3a3b46"));
  building((LOT.x0 + LOT.x1) / 2, LOT.z0, 6, { w: LOT.x1 - LOT.x0, floors: 2, seed: 77701, wall: "#5e5a62", shop: "none", siding: true, balcony: true }, "+z", "#3c3a44");
  const lots = 5;
  const bayW = (LOT.x1 - LOT.x0 - 0.4) / lots;
  const bayD = 5;
  const spaces: Space[] = [];
  for (let i = 0; i <= lots; i++) {
    const x = LOT.x0 + 0.2 + i * bayW;
    add(new THREE.PlaneGeometry(0.1, bayD).rotateX(-Math.PI / 2), white, x, -0.05, LOT.z0 + bayD / 2, false);
    if (i < lots) {
      spaces.push({ x: x + bayW / 2, z: LOT.z0 + bayD / 2 + 0.2, yaw: Math.PI });
      add(new THREE.BoxGeometry(1.3, 0.1, 0.16), lambert("#b8b4a8"), x + bayW / 2, 0.05, LOT.z0 + 0.6, false);
    }
  }
  add(new THREE.PlaneGeometry(LOT.x1 - LOT.x0 - 0.4, 0.1).rotateX(-Math.PI / 2), white, (LOT.x0 + LOT.x1) / 2, -0.05, LOT.z0 + bayD, false);
  const pSign = pixelTexture(16, 16, (g) => {
    g.fillStyle = "#e8c23a";
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = "#1e3a8a";
    g.fillRect(2, 2, 12, 12);
    g.fillStyle = "#f4f2ea";
    g.fillRect(5, 4, 2, 9);
    g.fillRect(5, 4, 5, 2);
    g.fillRect(5, 8, 5, 2);
    g.fillRect(9, 5, 2, 4);
  });
  add(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), iron, LOT.x0 + 0.5, 1.3, lotZ1 - 0.4, false);
  add(new THREE.BoxGeometry(0.7, 0.7, 0.05), new THREE.MeshLambertMaterial({ map: pSign, emissive: "#ffffff", emissiveMap: pSign, emissiveIntensity: 0.5 }), LOT.x0 + 0.5, 2.7, lotZ1 - 0.4, false);
  light((LOT.x0 + LOT.x1) / 2, 3.6, LOT.z0 + 3, 18, 14, "#f4e8c8");


  // ── the expressway: an elevated deck on pillars over the back road, sodium lamps, traffic ──
  const HW_Y = 7.4;
  const HW_HALF = 5.2;
  const HW_X0 = -105;
  const HW_X1 = 105;
  const hwConcrete = lambert("#8a8a90");
  const hwUnder = lambert("#4a4a52");
  slab(HW_X0, HW_X1, backZ - HW_HALF, backZ + HW_HALF, HW_Y - 0.9, HW_Y - 0.25, hwUnder, false);
  slab(HW_X0, HW_X1, backZ - HW_HALF, backZ + HW_HALF, HW_Y - 0.25, HW_Y, hwConcrete, false);
  for (const k of [-1, 1]) slab(HW_X0, HW_X1, backZ + k * HW_HALF - 0.25, backZ + k * HW_HALF + 0.25, HW_Y, HW_Y + 1.1, hwConcrete, false);
  ground(HW_X0, HW_X1, backZ - 0.07, backZ + 0.07, white).position.y = HW_Y + 0.01;
  const pillars: Rect[] = [];
  for (let x = Math.ceil((TOWN.x0 - 30) / 14) * 14; x <= TOWN.x1 + 30; x += 14) {
    add(new THREE.BoxGeometry(1.3, HW_Y - 0.9, 1.3), hwConcrete, x, (HW_Y - 0.9) / 2, backZ, false);
    // a hammerhead cap under the deck
    add(new THREE.BoxGeometry(1.6, 0.7, HW_HALF * 1.6), hwConcrete, x, HW_Y - 1.2, backZ, false);
    pillars.push({ x0: x - 0.75, x1: x + 0.75, z0: backZ - 0.75, z1: backZ + 0.75 });
  }
  // orange sodium lamps along the barrier, curving out over the lanes
  const sodium = new THREE.MeshBasicMaterial({ color: "#ffb054" });
  for (let x = HW_X0 + 6; x < HW_X1; x += 18) {
    for (const k of [-1, 1]) {
      const z = backZ + k * HW_HALF;
      add(new THREE.CylinderGeometry(0.07, 0.09, 4, 6), hwUnder, x + (k > 0 ? 9 : 0), HW_Y + 2, z, false);
      add(new THREE.BoxGeometry(0.1, 0.1, 1.6), hwUnder, x + (k > 0 ? 9 : 0), HW_Y + 4, z - k * 0.8, false);
      add(new THREE.BoxGeometry(0.4, 0.12, 0.25), sodium, x + (k > 0 ? 9 : 0), HW_Y + 3.95, z - k * 1.55, false);
    }
  }
  // green direction signs on a gantry, one each way
  const signTexFor = (seed: number) =>
    pixelTexture(48, 16, (g) => {
      g.fillStyle = "#1f6a3c";
      g.fillRect(0, 0, 48, 16);
      g.fillStyle = "#f2f2ea";
      g.fillRect(1, 1, 46, 1);
      g.fillRect(1, 14, 46, 1);
      const r = rng(seed);
      for (let x = 4; x < 30; x += 6) glyph(g, x, 4, 5, r);
      g.fillRect(36, 7, 8, 2);
      g.fillRect(41, 5, 2, 6);
    });
  for (const [x, k] of [[-18, 1], [24, -1]] as const) {
    for (const z of [backZ - HW_HALF + 0.3, backZ + HW_HALF - 0.3]) add(new THREE.BoxGeometry(0.18, 4.6, 0.18), hwUnder, x, HW_Y + 2.3, z, false);
    add(new THREE.BoxGeometry(0.16, 0.2, HW_HALF * 2 - 0.6), hwUnder, x, HW_Y + 4.5, backZ, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.4), new THREE.MeshLambertMaterial({ map: signTexFor(4100 + x), emissive: "#ffffff", emissiveMap: signTexFor(4100 + x), emissiveIntensity: 0.35 }));
    sign.position.set(x - k * 0.1, HW_Y + 3.7, backZ + k * 2.4);
    sign.rotation.y = k > 0 ? -Math.PI / 2 : Math.PI / 2;
    group.add(sign);
  }
  // traffic up on the deck: head and tail lights sweeping by, keeping left
  const hwTraffic = new THREE.Group();
  group.add(hwTraffic);
  const hwCars = [...Array(10).keys()].map((i) => {
    const c = new THREE.Group();
    const dir = i % 2 ? 1 : -1;
    c.add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 1.6), lambert(["#2a2c34", "#c8c6be", "#3a4458", "#6a2a24"][i % 4])));
    c.children[0].position.y = 0.75;
    for (const z of [-0.55, 0.55]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.3), new THREE.MeshBasicMaterial({ color: "#fff4dc" }));
      h.position.set(1.82, 0.8, z);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.3), new THREE.MeshBasicMaterial({ color: "#ff3a2a" }));
      t.position.set(-1.82, 0.85, z);
      c.add(h, t);
    }
    c.rotation.y = dir > 0 ? 0 : Math.PI;
    c.position.set(0, HW_Y, backZ - dir * (i % 4 < 2 ? 1.4 : 3.6));
    hwTraffic.add(c);
    return { c, dir, speed: 16 + (i * 7) % 9, start: i * 37 };
  });
  animated.push((t) => {
    const run = HW_X1 - HW_X0;
    for (const h of hwCars) {
      const along = (t * h.speed + h.start) % run;
      h.c.position.x = h.dir > 0 ? HW_X0 + along : HW_X1 - along;
    }
  });

  const town: Town = {
    drivable: [
      { x0: TOWN.x0, x1: TOWN.x1, z0: ROOM.z1 + T + 0.1, z1: FAR_Z },
      { x0: TOWN.eastIn + SIDE, x1: TOWN.x1 - SIDE, z0: STREET_Z, z1: TOWN.z1 - SIDE },
      { x0: TOWN.x0 + SIDE, x1: TOWN.westIn - SIDE, z0: STREET_Z, z1: TOWN.z1 - SIDE },
      { x0: TOWN.x0 + SIDE, x1: TOWN.x1 - SIDE, z0: TOWN.backIn + SIDE, z1: TOWN.z1 - SIDE },
      { x0: LOT.x0, x1: LOT.x1, z0: LOT.z0, z1: lotZ1 + 0.2 },
    ],
    // telegraph poles on the pavements, and the lot's sign
    solid: [
      ...nearPoles.map((x) => ({ x0: x - 0.2, x1: x + 0.2, z0: STREET_Z - 0.45, z1: STREET_Z - 0.05 })),
      ...farPoles.map((x) => ({ x0: x - 0.2, x1: x + 0.2, z0: FAR_Z - 0.45, z1: FAR_Z - 0.05 })),
      { x0: LOT.x0 + 0.35, x1: LOT.x0 + 0.65, z0: lotZ1 - 0.55, z1: lotZ1 - 0.25 },
      ...pillars,
    ],
    spaces,
  };
  // and on foot: the pavements, the roads and the car park are open; the blocks are not
  obstacles.push(
    { x0: TOWN.x0 - 1, z0: -13, x1: ROOM.x0, z1: ROOM.z1 + T },
    { x0: 12, z0: -13, x1: LOT.x0, z1: ROOM.z0 },
    { x0: 14, z0: ROOM.z0, x1: LOT.x0, z1: ROOM.z1 + T },
    { x0: LOT.x0, z0: -13, x1: LOT.x1, z1: LOT.z0 },
    { x0: LOT.x1, z0: -13, x1: TOWN.x1 + 1, z1: ROOM.z1 + T },
    { x0: TOWN.westIn, z0: FAR_Z, x1: TOWN.eastIn, z1: TOWN.backIn },
    ...town.solid,
  );

  // hundreds of draw calls become a few dozen. animated parts live in their own
  // sub-groups and seat pick boxes are invisible, so both stay as they are.
  mergeChildren(group);
  group.add(clockGroup);

  return {
    group,
    seats,
    obstacles,
    navBounds: { x0: TOWN.x0, x1: TOWN.x1, z0: GARDEN.z0, z1: TOWN.z1 },
    town,
    cameraBoxes: [
      // outdoors: over the street and the roads, and the car park
      new THREE.Box3(new THREE.Vector3(TOWN.x0 - 6, 0.35, ROOM.z1 + T + 0.15), new THREE.Vector3(TOWN.x1 + 6, 30, TOWN.z1 + 6)),
      new THREE.Box3(new THREE.Vector3(LOT.x0 + 0.1, 0.35, LOT.z0 + 0.1), new THREE.Vector3(LOT.x1 - 0.1, 14, ROOM.z1 + T + 0.5)),
      new THREE.Box3(new THREE.Vector3(ROOM.x0 + 0.15, 0.35, ROOM.z0 + 0.15), new THREE.Vector3(ROOM.x1 - 0.15, CAM_TOP, ROOM.z1 - 0.15)),
      new THREE.Box3(new THREE.Vector3(ALCOVE.x0 + 0.15, 0.35, ALCOVE.z0 + 0.15), new THREE.Vector3(ALCOVE.x1 - 0.15, LOW - 0.3, ROOM.z1 - 0.15)),
      new THREE.Box3(new THREE.Vector3(GARDEN.x0 + 0.15, 0.35, GARDEN.z0 + 0.2), new THREE.Vector3(GARDEN.x1 - 0.2, 2.4, GARDEN.z1 - 0.1)),
    ],
    garden: GARDEN,
    entrance: new THREE.Vector2(0, ROOM.z1 + 1.2),
    barista: new THREE.Vector3(-1.4, BARISTA_STEP, -4.05),
    machines,
    notebooks,
    pegboard,
    shelf,
    notesSpot: { x: -4.2, z: -1.85 },
    boardPicks: clickables,
    mural: muralWall,
    muralPick: muralPick!,
    muralSpot: { x: -4.25, z: 0.35 },
    sendCar,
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
