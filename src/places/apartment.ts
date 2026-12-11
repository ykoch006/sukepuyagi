// your apartment: a small room at night, seen from one corner like a diorama.
// you're in it: walk about (click the floor, or wasd), sit on a chair, the
// sofa or the bed. a place: entered into a host element, everything it made
// is thrown away on leave, so only the place you're in is ever loaded.
// furniture sits on the grid from shared/furniture.ts; the server checks
// layouts the same way.

import * as THREE from "three";
import { createLook } from "../cafe/look";
import { Patron } from "../cafe/patron";
import type { Seat } from "../cafe/room";
import type { Appearance } from "../cafe/character";
import { CAP, DOORS, FLOORS, LIGHTS, PIECE, PIECES, ROOM, WALLS, cleanLayout, size, usable, type Door, type Layout, type Piece, type Placed, type Shelf } from "../../shared/furniture";
import { buildPiece, sitsOf } from "./furniture";

export type HomeLink = {
  load: () => Promise<Layout>;
  save: (layout: Layout) => void;
  owned: (item: string) => boolean;
  price: (item: string) => number;
  buy: (item: string, done: (ok: boolean) => void) => void;
  onOwned: (fn: () => void) => () => void;
  look: () => Appearance;
  // your mixtapes and records, for the shelves (and for visitors to see)
  shelf: () => Shelf;
  playTape: (i: number) => void;
  openLaptop: () => void;
  // who may come in (null: not signed in, so nobody can)
  door: Door | null;
  setDoor: (d: Door) => void;
  letIn: (publicId: string, yes: boolean) => void;
  // where you are, for anyone else in the room
  step: (x: number, z: number, yaw: number, sit: boolean) => void;
};
// someone else's room, as the server handed it over
export type Visit = { name: string; layout: Layout; shelf: Shelf };
export type Rates = { focused: number; background: number; lowPower: boolean; reduceMotion: boolean };
export type Folk = { id: number; name: string; look: Appearance; pos: { x: number; z: number; yaw: number; sit?: boolean } | null };
const DOOR_LABEL: Record<Door, string> = { closed: "closed", friends: "friends ring", invited: "invited only" };

const C = 0.6; // metres a cell
const W = ROOM.w * C;
const D = ROOM.d * C;
const WALL = 2.6;
const RENDER_HEIGHT = 360;
const MARGIN = 0.18; // how close to a wall you can walk

function texture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// a little repeatable noise so flat surfaces aren't dead
function speckle(g: CanvasRenderingContext2D, base: string, dots: string[], n: number) {
  g.fillStyle = base;
  g.fillRect(0, 0, 64, 64);
  let s = 11;
  for (let i = 0; i < n; i++) {
    s = (s * 9301 + 49297) % 233280;
    g.fillStyle = dots[i % dots.length];
    g.fillRect(s % 64, Math.floor(s / 64) % 64, 1, 1);
  }
}
const bricks = (mortar: string, faces: string[]) => (g: CanvasRenderingContext2D) => {
  g.fillStyle = mortar;
  g.fillRect(0, 0, 64, 64);
  for (let row = 0; row < 8; row++)
    for (let col = -1; col < 4; col++) {
      g.fillStyle = faces[(row * 7 + col * 3 + 8) % faces.length];
      g.fillRect(col * 16 + (row % 2) * 8 + 1, row * 8 + 1, 14, 6);
    }
};
const planks = (tones: string[], seam: string) => (g: CanvasRenderingContext2D) => {
  for (let i = 0; i < 8; i++) {
    g.fillStyle = tones[i % tones.length];
    g.fillRect(0, i * 8, 64, 8);
    g.fillStyle = seam;
    g.fillRect(0, i * 8 + 7, 64, 1);
    g.fillRect(((i * 23) % 48) + 8, i * 8, 1, 7);
  }
};
// walls and floors, by the names in shared/furniture.json. size: metres one tile covers
const SURFACE: Record<string, { draw: (g: CanvasRenderingContext2D) => void; size: number }> = {
  brick: { draw: bricks("#4a2a24", ["#8a3e30", "#7d372b", "#934535", "#6f3226"]), size: 1.2 },
  "dark brick": { draw: bricks("#1e1a1c", ["#3a3034", "#33292c", "#40363a", "#2c2426"]), size: 1.2 },
  plaster: { draw: (g) => speckle(g, "#b8a888", ["#a89878", "#c4b494"], 500), size: 1.6 },
  "wood panels": {
    draw: (g) => {
      for (let i = 0; i < 4; i++) {
        g.fillStyle = ["#5a3a24", "#4e321e", "#60402a", "#553822"][i];
        g.fillRect(i * 16, 0, 16, 64);
        g.fillStyle = "#2e1e12";
        g.fillRect(i * 16 + 15, 0, 1, 64);
      }
    },
    size: 1.2,
  },
  "green tiles": {
    draw: (g) => {
      g.fillStyle = "#1e2a26";
      g.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        g.fillStyle = ["#3a6a5a", "#346050", "#407262"][(x + y * 2) % 3];
        g.fillRect(x * 16 + 1, y * 16 + 1, 14, 14);
      }
    },
    size: 0.8,
  },
  "dark planks": { draw: planks(["#3b2a22", "#34251e", "#40302a", "#382820"], "#21170f"), size: 1.2 },
  "pale planks": { draw: planks(["#a88a64", "#9c7e5a", "#b0926a", "#a2845e"], "#6a5238"), size: 1.2 },
  tatami: {
    draw: (g) => {
      speckle(g, "#a8a064", ["#9a925a", "#b4ac70"], 700);
      g.fillStyle = "#3a3424";
      g.fillRect(0, 0, 64, 2);
      g.fillRect(0, 32, 64, 2);
      g.fillRect(31, 0, 2, 32);
    },
    size: 1.8,
  },
  checker: {
    draw: (g) => {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        g.fillStyle = (x + y) % 2 ? "#2a2a30" : "#c8c0b0";
        g.fillRect(x * 16, y * 16, 16, 16);
      }
    },
    size: 1.2,
  },
  concrete: { draw: (g) => speckle(g, "#4a4a4e", ["#424246", "#545458", "#3c3c40"], 900), size: 1.6 },
};
// lighting: the bulb, the room's fill, and the city through the window
const LIGHTING: Record<string, { bulb: string; power: number; fill: string; fillPower: number; city: string; cityPower: number }> = {
  warm: { bulb: "#ffc890", power: 6, fill: "#7a7aa8", fillPower: 0.6, city: "#7088c8", cityPower: 4 },
  dim: { bulb: "#ffa860", power: 2.4, fill: "#5a5a80", fillPower: 0.35, city: "#6070b0", cityPower: 3 },
  cool: { bulb: "#dce6ff", power: 5, fill: "#8a9ac8", fillPower: 0.7, city: "#7088c8", cityPower: 4 },
  neon: { bulb: "#ff6ab0", power: 3.6, fill: "#7a5aa8", fillPower: 0.45, city: "#40d0ff", cityPower: 7 },
};
// the night outside: a few buildings with lit windows, rain-dark sky
const night = () =>
  texture(96, 64, (g) => {
    g.fillStyle = "#141632";
    g.fillRect(0, 0, 96, 64);
    let x = 0;
    let s = 7;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    while (x < 96) {
      const bw = 10 + Math.floor(rnd() * 14);
      const bh = 20 + Math.floor(rnd() * 36);
      g.fillStyle = "#0a0b1c";
      g.fillRect(x, 64 - bh, bw, bh);
      for (let wy = 64 - bh + 3; wy < 62; wy += 5)
        for (let wx = x + 2; wx < x + bw - 2; wx += 4)
          if (rnd() < 0.22) {
            g.fillStyle = rnd() < 0.8 ? "#e8b860" : "#9ad0e8";
            g.fillRect(wx, wy, 2, 2);
          }
      x += bw + 1;
    }
  });

const HINT = "click the floor to walk, or wasd. click a seat to sit, the desk or its chair for your laptop, a lamp or a shelf";
export async function enterApartment(host: HTMLElement, link: HomeLink, opts: { visit?: Visit; rates: () => Rates }) {
  const visit = opts.visit ?? null;
  const root = document.createElement("div");
  root.className = "place";
  root.innerHTML = `<canvas class="canvas" aria-label="${visit ? "a friend's apartment" : "your apartment"}"></canvas>
    <div class="placeBar">
      <button type="button" data-a="edit" aria-expanded="false">arrange</button>
      <label class="placeDoor">door <select>${DOORS.map((d) => `<option value="${d}">${DOOR_LABEL[d]}</option>`).join("")}</select></label>
      <span class="placeHint">${HINT}</span>
    </div>
    <div class="doorbell" role="alert" hidden><span></span><button type="button" data-a="in">let them in</button><button type="button" data-a="out">not now</button></div>
    <div class="shelfPanel" hidden></div>
    <div class="tray" hidden></div>`;
  // first in the stage, so the café's own controls stay on top
  host.prepend(root);
  const canvas = root.querySelector("canvas")!;
  const tray = root.querySelector<HTMLElement>(".tray")!;
  const editBtn = root.querySelector<HTMLButtonElement>('[data-a="edit"]')!;
  const hint = root.querySelector<HTMLElement>(".placeHint")!;
  const doorEl = root.querySelector<HTMLLabelElement>(".placeDoor")!;
  const doorSel = doorEl.querySelector("select")!;
  const bell = root.querySelector<HTMLElement>(".doorbell")!;
  const shelfPanel = root.querySelector<HTMLElement>(".shelfPanel")!;
  // a visitor looks round; only the host arranges, and only a signed-in host has a door
  editBtn.hidden = !!visit;
  doorEl.hidden = !!visit || !link.door;
  if (link.door) doorSel.value = link.door;
  doorSel.onchange = () => link.setDoor(doorSel.value as Door);
  if (visit) hint.textContent = `${visit.name}'s room. click the floor to walk, or a seat to sit`;
  let ringing: string | null = null;
  bell.onclick = (e) => {
    const a = (e.target as HTMLElement).closest("button")?.dataset.a;
    if (!a || !ringing) return;
    link.letIn(ringing, a === "in");
    ringing = null;
    bell.hidden = true;
  };

  let rates = opts.rates();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  const look = createLook(renderer, scene);
  renderer.shadowMap.autoUpdate = false;
  scene.background = new THREE.Color("#0b0a12");
  scene.fog = null;
  let fill: THREE.HemisphereLight | null = null;
  scene.traverse((o) => o instanceof THREE.HemisphereLight && (fill = o));
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  const centre = new THREE.Vector3(W / 2, 0.8, D / 2);
  const overhead = new THREE.Vector3(W / 2 + 5.4, 5.0, D / 2 + 6.0);
  camera.position.copy(overhead);
  camera.lookAt(centre);
  // first person: behind your eyes, turned by dragging (yaw as the café's camera has it)
  let fp = false;
  let fpYaw = 0;
  let fpPitch = 0.1;
  let fpDrag: { x: number; y: number; moved: number; e: PointerEvent } | null = null;
  let tap: ((c: HTMLCanvasElement) => void) | null = null;
  const eye = new THREE.Vector3();
  const lookAt = new THREE.Vector3();

  // ── the room: a floor slab and two walls, open to the camera ──
  const made: { dispose(): void }[] = [];
  const mat = (o: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial(o);
    made.push(m);
    return m;
  };
  const floorMat = mat({});
  const backMat = mat({});
  const sideMat = mat({});
  const edge = mat({ color: "#2a1e18" });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 0.3, D + 0.2), [edge, edge, floorMat, edge, edge, edge]);
  slab.position.set(W / 2, -0.15, D / 2);
  slab.receiveShadow = true;
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, WALL, 0.2), backMat);
  backWall.position.set(W / 2, WALL / 2, -0.1);
  backWall.receiveShadow = true;
  const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, WALL, D), sideMat);
  sideWall.position.set(-0.1, WALL / 2, D / 2);
  sideWall.receiveShadow = true;
  // the two walls the overhead view leaves off: only there in first person
  const frontWall = new THREE.Mesh(backWall.geometry, backMat);
  frontWall.position.set(W / 2, WALL / 2, D + 0.1);
  const rightWall = new THREE.Mesh(sideWall.geometry, sideMat);
  rightWall.position.set(W + 0.1, WALL / 2, D / 2);
  frontWall.visible = rightWall.visible = false;
  scene.add(slab, backWall, sideWall, frontWall, rightWall);
  // walls and floor change with your choices: a texture per surface, made on demand
  const surfaces: THREE.Texture[] = [];
  function surface(m: THREE.MeshLambertMaterial, name: string, w: number, h: number) {
    const s = SURFACE[name] ?? SURFACE.brick;
    const t = texture(64, 64, s.draw);
    t.repeat.set(w / s.size, h / s.size);
    surfaces.push(t);
    m.map?.dispose();
    m.map = t;
    m.needsUpdate = true;
  }
  const tNight = night();
  made.push(tNight);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0), new THREE.MeshBasicMaterial({ map: tNight }));
  made.push(pane.material as THREE.Material);
  pane.position.set(W * 0.62, 1.55, 0.03);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.12, 0.05), mat({ color: "#1c2a26" }));
  frame.position.set(W * 0.62, 1.55, -0.02);
  scene.add(frame, pane);
  const bulb = new THREE.PointLight("#ffc890", 6, 7, 1.6);
  bulb.position.set(W / 2, WALL - 0.3, D / 2);
  bulb.castShadow = true;
  bulb.shadow.mapSize.set(512, 512);
  bulb.shadow.bias = -0.002;
  const city = new THREE.SpotLight("#7088c8", 4, 8, 0.8, 0.6, 1.4);
  city.position.set(W * 0.62, 1.6, -0.6);
  city.target.position.set(W * 0.55, 0, D * 0.6);
  scene.add(bulb, city, city.target);
  function dress() {
    surface(floorMat, layout.floor, W, D);
    surface(backMat, layout.wall, W, WALL);
    surface(sideMat, layout.wall, D, WALL);
    const l = LIGHTING[layout.light] ?? LIGHTING.warm;
    bulb.color.set(l.bulb);
    bulb.intensity = l.power;
    city.color.set(l.city);
    city.intensity = l.cityPower;
    if (fill) {
      (fill as THREE.HemisphereLight).color.set(l.fill);
      (fill as THREE.HemisphereLight).intensity = l.fillPower;
    }
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  // the grid, while you're arranging
  const grid = new THREE.GridHelper(Math.max(W, D), Math.max(ROOM.w, ROOM.d), "#d8b070", "#d8b070");
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.18;
  grid.scale.set(W / Math.max(W, D), 1, D / Math.max(W, D));
  grid.position.set(W / 2, 0.004, D / 2);
  grid.visible = false;
  scene.add(grid);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ visible: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, 0, D / 2);
  scene.add(floor);

  // drawn again when something changed, and steadily while you're moving
  let dirty = true;

  // ── furniture ──
  let layout: Layout = visit ? visit.layout : await link.load();
  let shelf: Shelf = visit ? visit.shelf : link.shelf();
  const groups = new Map<THREE.Object3D, Placed>();
  const placedRoot = new THREE.Group();
  scene.add(placedRoot);
  // cells taken by solid furniture: you walk round them
  let blocked = new Set<number>();
  const cellOf = (x: number, z: number) => ({ i: Math.floor(x / C), j: Math.floor(z / C) });
  const put = (g: THREE.Object3D, it: { p: string; x: number; z: number; r: number }) => {
    const s = size(PIECE.get(it.p)!, it.r);
    g.position.set((it.x + s.w / 2) * C, 0, (it.z + s.d / 2) * C);
    g.rotation.y = (-it.r * Math.PI) / 2;
  };
  // lamps and signs light the room, the first few only, to stay cheap
  let lit = 0;
  const lights = () => lit++ < 3;
  function rebuild() {
    lit = 0;
    for (const g of [...placedRoot.children]) {
      placedRoot.remove(g);
      disposeTree(g);
    }
    groups.clear();
    blocked = new Set();
    for (const it of layout.items) {
      const piece = PIECE.get(it.p)!;
      const g = buildPiece(piece, C, lights(), shelf);
      put(g, it);
      placedRoot.add(g);
      groups.set(g, it);
      if (piece.flat) continue;
      const s = size(piece, it.r);
      for (let i = it.x; i < it.x + s.w; i++) for (let j = it.z; j < it.z + s.d; j++) blocked.add(j * ROOM.w + i);
    }
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  let saveTimer = 0;
  const changed = () => {
    rebuild();
    standClear();
    clearTimeout(saveTimer);
    if (!visit) saveTimer = window.setTimeout(() => link.save(layout), 600);
  };
  rebuild();
  dress();

  // ── you ──
  const free = (x: number, z: number) => {
    if (x < MARGIN || z < MARGIN || x > W - MARGIN || z > D - MARGIN) return false;
    const { i, j } = cellOf(x, z);
    return !blocked.has(j * ROOM.w + i);
  };
  const freeCell = (i: number, j: number) => i >= 0 && j >= 0 && i < ROOM.w && j < ROOM.d && !blocked.has(j * ROOM.w + i);
  const middle = (i: number, j: number) => new THREE.Vector2((i + 0.5) * C, (j + 0.5) * C);
  // the shortest way over free cells, from where you are to any of the goals
  function route(goals: { i: number; j: number }[]): THREE.Vector2[] | null {
    const from = cellOf(me.x, me.z);
    const want = new Set(goals.filter((g) => freeCell(g.i, g.j)).map((g) => g.j * ROOM.w + g.i));
    if (!want.size) return null;
    const start = from.j * ROOM.w + from.i;
    const back = new Map<number, number>([[start, -1]]);
    const queue = [start];
    while (queue.length) {
      const c = queue.shift()!;
      if (want.has(c)) {
        const path: THREE.Vector2[] = [];
        for (let k = c; k !== start && k >= 0; k = back.get(k)!) path.unshift(middle(k % ROOM.w, Math.floor(k / ROOM.w)));
        return path;
      }
      const i = c % ROOM.w;
      const j = Math.floor(c / ROOM.w);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = (j + dj) * ROOM.w + (i + di);
        if (!freeCell(i + di, j + dj) || back.has(n)) continue;
        back.set(n, c);
        queue.push(n);
      }
    }
    return null;
  }
  const me = new Patron(link.look(), 1);
  scene.add(me.figure.root);
  // the others in the room, by connection id
  const folk = new Map<number, Patron>();
  // where you are, said a few times a second while you move, once when you stop
  let lastSent: string | null = null;
  let sentAt = 0;
  const tellStep = (now: number) => {
    if (now - sentAt < 200) return;
    const sit = me.state === "seated";
    const k = `${me.x.toFixed(2)},${me.z.toFixed(2)},${me.yaw.toFixed(1)},${sit}`;
    if (k === lastSent) return;
    lastSent = k;
    sentAt = now;
    link.step(me.x, me.z, me.yaw, sit);
  };
  // start somewhere free near the middle of the room
  function standClear() {
    if (me.state === "seated" || me.state === "climb") {
      // the seat you're on was moved: up you get
      if (!seats().some((s) => Math.abs(s.x - me.x) < 0.05 && Math.abs(s.z - me.z) < 0.05)) me.walkTo([]);
      return;
    }
    if (free(me.x, me.z)) return;
    for (let r = 0; r < Math.max(ROOM.w, ROOM.d); r++)
      for (let i = 0; i < ROOM.w; i++)
        for (let j = 0; j < ROOM.d; j++)
          if (Math.abs(i - ROOM.w / 2) + Math.abs(j - ROOM.d / 2) <= r && freeCell(i, j)) {
            const m = middle(i, j);
            return me.place(m.x, m.y, me.yaw);
          }
  }
  // facing the camera on arrival
  // a visitor comes in a step to the side of where the host would stand
  me.place(W / 2 + (visit ? -0.9 : 0), D - 0.5, Math.atan2(camera.position.x - W / 2, camera.position.z - D / 2));
  standClear();

  // the seats furniture offers, as the café's seats are shaped
  function seats(): (Seat & { piece: Placed })[] {
    const out: (Seat & { piece: Placed })[] = [];
    for (const it of layout.items) {
      const piece = PIECE.get(it.p)!;
      const s = size(piece, it.r);
      const cx = (it.x + s.w / 2) * C;
      const cz = (it.z + s.d / 2) * C;
      const th = (-it.r * Math.PI) / 2;
      for (const spot of sitsOf(piece, C)) {
        const x = cx + spot.x * Math.cos(th) + spot.z * Math.sin(th);
        const z = cz - spot.x * Math.sin(th) + spot.z * Math.cos(th);
        out.push({ id: out.length, label: piece.name, x, z, yaw: th, height: spot.y, stand: new THREE.Vector2(x, z), desk: new THREE.Vector3(x, 0, z), pick: undefined as unknown as THREE.Mesh, piece: it });
      }
    }
    return out;
  }
  // sit on the nearest spot of that piece: walk to a free cell beside it first
  function sitOn(it: Placed) {
    const spots = seats().filter((s) => s.piece === it);
    if (!spots.length) return false;
    const s = size(PIECE.get(it.p)!, it.r);
    const around: { i: number; j: number }[] = [];
    for (let i = it.x - 1; i <= it.x + s.w; i++) for (let j = it.z - 1; j <= it.z + s.d; j++) if (i < it.x || j < it.z || i >= it.x + s.w || j >= it.z + s.d) around.push({ i, j });
    const path = route(around);
    if (!path) return true;
    const end = path.at(-1) ?? new THREE.Vector2(me.x, me.z);
    const seat = spots.reduce((a, b) => (Math.hypot(a.x - end.x, a.z - end.y) <= Math.hypot(b.x - end.x, b.z - end.y) ? a : b));
    seat.stand = end.clone();
    me.goTo(seat, path);
    return true;
  }
  // sat down on a chair at your desk: the laptop opens once you're down
  let atDesk = false;
  const byDesk = (it: Placed) =>
    it.p === "chair" &&
    layout.items.some((d) => {
      if (d.p !== "desk") return false;
      const s = size(PIECE.get(d.p)!, d.r);
      return it.x >= d.x - 1 && it.x <= d.x + s.w && it.z >= d.z - 1 && it.z <= d.z + s.d;
    });
  // walk up beside a piece, then do something with it
  function walkUp(it: Placed, then: () => void) {
    const s = size(PIECE.get(it.p)!, it.r);
    const around: { i: number; j: number }[] = [];
    for (let i = it.x - 1; i <= it.x + s.w; i++) for (let j = it.z - 1; j <= it.z + s.d; j++) if (i < it.x || j < it.z || i >= it.x + s.w || j >= it.z + s.d) around.push({ i, j });
    const path = route(around);
    if (!path) return then();
    me.walkTo(path, then);
  }
  // the things in a room you can use: the desk, lamps, the shelves
  const USE = new Set(["desk", "lamp", "neon", "tapes", "records", "crate", "turntable"]);
  function use(it: Placed) {
    if (it.p === "lamp" || it.p === "neon") {
      // on and off, just for now
      const g = [...groups].find(([, x]) => x === it)?.[0];
      g?.traverse((o) => {
        if (o instanceof THREE.PointLight) o.visible = !o.visible;
        else if (o instanceof THREE.Mesh && (o.material as THREE.MeshLambertMaterial).emissive?.getHex()) {
          const m = o.material as THREE.MeshLambertMaterial;
          m.emissiveIntensity = m.emissiveIntensity ? 0 : 0.9;
        }
      });
      renderer.shadowMap.needsUpdate = true;
      dirty = true;
      return;
    }
    if (it.p === "desk") {
      if (visit) return showShelf(`${visit.name}'s desk. their laptop's their own.`);
      return walkUp(it, link.openLaptop);
    }
    walkUp(it, () => showShelf());
  }
  // what's on the shelves: tapes to put on (your own), records to look at
  const li = (text: string, cls = "") => Object.assign(document.createElement("li"), { className: cls, textContent: text });
  function showShelf(note?: string) {
    shelfPanel.replaceChildren();
    const head = document.createElement("div");
    head.className = "shelfHead";
    head.textContent = note ?? (visit ? `${visit.name}'s tapes and records` : "your tapes and records");
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "close";
    close.onclick = () => (shelfPanel.hidden = true);
    head.append(close);
    shelfPanel.append(head);
    const list = (title: string, rows: HTMLElement[], empty: string) => {
      const h = document.createElement("h3");
      h.textContent = title;
      const ul = document.createElement("ul");
      ul.append(...(rows.length ? rows : [li(empty, "shelfEmpty")]));
      shelfPanel.append(h, ul);
    };
    if (!note) {
      list(
        "mixtapes",
        shelf.tapes.map((t, i) => {
          const row = li("");
          const dot = document.createElement("span");
          dot.className = "shelfTape";
          dot.style.background = t.color;
          row.append(dot, document.createTextNode(t.name));
          if (!visit) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = "put it on";
            b.onclick = () => link.playTape(i);
            row.append(b);
          }
          return row;
        }),
        visit ? "no tapes yet." : "no tapes yet: make one in mixtapes on your laptop.",
      );
      list("records", shelf.records.map((r) => li(r.channel ? `${r.title} · ${r.channel}` : r.title)), visit ? "no records yet." : "the songs on your mixtapes go on the record display.");
    }
    shelfPanel.hidden = false;
  }

  // keys walk you about, the way the café's do, along the camera's view
  const held = new Set<string>();
  const KEYS: Record<string, [number, number]> = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  const fwd = new THREE.Vector2(centre.x - camera.position.x, centre.z - camera.position.z).normalize();
  const walkByHand = (dt: number) => {
    let ix = 0;
    let iz = 0;
    for (const k of held) [ix, iz] = [ix + KEYS[k][0], iz + KEYS[k][1]];
    if (!ix && !iz && !me.walkingByHand) return;
    const f = fp ? new THREE.Vector2(-Math.sin(fpYaw), -Math.cos(fpYaw)) : fwd;
    me.steer(f.x * iz - f.y * ix, f.y * iz + f.x * ix, dt, free);
  };

  // ── arranging: hold a piece, move it over the grid, click to set it down ──
  let editing = false;
  let holding: { piece: Piece; r: number; at: { x: number; z: number } | null } | null = null;
  let ghost: THREE.Object3D | null = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const youCell = () => {
    const { i, j } = cellOf(me.x, me.z);
    return j * ROOM.w + i;
  };
  // a piece fits if the layout keeps it, and it isn't on top of you
  const fits = (it: Placed) => {
    if (cleanLayout({ ...layout, items: [...layout.items, it] }, link.owned).items.length !== layout.items.length + 1) return false;
    const piece = PIECE.get(it.p)!;
    if (piece.flat || me.state === "seated") return true;
    const s = size(piece, it.r);
    const c = youCell();
    const i = c % ROOM.w;
    const j = Math.floor(c / ROOM.w);
    return !(i >= it.x && i < it.x + s.w && j >= it.z && j < it.z + s.d);
  };
  function setGhost() {
    if (ghost) {
      scene.remove(ghost);
      disposeTree(ghost);
      ghost = null;
    }
    dirty = true;
    if (!holding?.at) return;
    const it = { p: holding.piece.id, ...holding.at, r: holding.r };
    ghost = buildPiece(holding.piece, C, false);
    const ok = fits(it);
    ghost.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = (o.material as THREE.MeshLambertMaterial).clone();
        m.transparent = true;
        m.opacity = 0.6;
        m.emissive = new THREE.Color(ok ? "#2a6a3a" : "#7a2020");
        o.material = m;
        o.castShadow = false;
      }
    });
    put(ghost, it);
    scene.add(ghost);
  }
  const pointAt = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const cellUnder = () => {
    const hit = ray.intersectObject(floor)[0];
    if (!hit) return null;
    if (!holding) return cellOf(hit.point.x, hit.point.z);
    const s = size(holding.piece, holding.r);
    const x = Math.min(ROOM.w - s.w, Math.max(0, Math.floor(hit.point.x / C - s.w / 2 + 0.5)));
    const z = Math.min(ROOM.d - s.d, Math.max(0, Math.floor(hit.point.z / C - s.d / 2 + 0.5)));
    return { i: x, j: z };
  };
  const pieceUnder = () => {
    const hit = ray.intersectObjects(placedRoot.children, true)[0];
    let g: THREE.Object3D | null = hit?.object ?? null;
    while (g && !groups.has(g)) g = g.parent;
    return (g && groups.get(g)) ?? null;
  };
  const onMove = (e: PointerEvent) => {
    pointAt(e);
    if (!holding) {
      // a hand over what you can sit on
      const under = pieceUnder();
      canvas.style.cursor = !editing && under && (USE.has(under.p) || sitsOf(PIECE.get(under.p)!, C).length) ? "pointer" : editing && under ? "grab" : "default";
      return;
    }
    const at = cellUnder();
    if (at && (at.i !== holding.at?.x || at.j !== holding.at?.z)) {
      holding.at = { x: at.i, z: at.j };
      setGhost();
    }
  };
  // in first person a drag looks round; a click (no drag) does what it always does
  const fpMove = (e: PointerEvent) => {
    if (!fpDrag) return;
    const dx = e.clientX - fpDrag.x;
    const dy = e.clientY - fpDrag.y;
    fpDrag.x = e.clientX;
    fpDrag.y = e.clientY;
    fpDrag.moved += Math.abs(dx) + Math.abs(dy);
    if (fpDrag.moved <= 6) return;
    fpYaw -= dx * 0.006;
    fpPitch = Math.min(1.2, Math.max(-1.1, fpPitch + dy * 0.004));
    dirty = true;
  };
  const fpUp = () => {
    const d = fpDrag;
    fpDrag = null;
    if (d && d.moved <= 6) act(d.e);
  };
  const onDown = (e: PointerEvent) => {
    if (fp && !editing) {
      fpDrag = { x: e.clientX, y: e.clientY, moved: 0, e };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
      return;
    }
    act(e);
  };
  const act = (e: PointerEvent) => {
    pointAt(e);
    if (!editing) {
      // walking: sit on what you clicked, or go to that spot on the floor
      const it = pieceUnder();
      atDesk = false;
      if (it && USE.has(it.p)) return use(it);
      if (it && sitOn(it)) {
        atDesk = !visit && byDesk(it);
        return;
      }
      const at = cellUnder();
      if (!at) return;
      const path = route([at]);
      if (path) me.walkTo(path);
      return;
    }
    if (e.button === 2 && holding) {
      e.preventDefault();
      return turn();
    }
    if (holding) {
      const at = cellUnder();
      if (!at) return;
      const it = { p: holding.piece.id, x: at.i, z: at.j, r: holding.r };
      if (!fits(it)) return;
      layout = { ...layout, items: [...layout.items, it] };
      holding = null;
      setGhost();
      changed();
      paintTray();
      return;
    }
    const it = pieceUnder();
    if (!it) return;
    layout = { ...layout, items: layout.items.filter((x) => x !== it) };
    holding = { piece: PIECE.get(it.p)!, r: it.r, at: { x: it.x, z: it.z } };
    changed();
    setGhost();
  };
  const turn = () => {
    if (!holding) return;
    holding.r = (holding.r + 1) % 4;
    const s = size(holding.piece, holding.r);
    if (holding.at) holding.at = { x: Math.min(holding.at.x, ROOM.w - s.w), z: Math.min(holding.at.z, ROOM.d - s.d) };
    setGhost();
  };
  const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]");
  const onKey = (e: KeyboardEvent) => {
    if (typing(e)) return;
    if (KEYS[e.code] && !e.ctrlKey && !e.metaKey) {
      held.add(e.code);
      return;
    }
    if (!editing) return;
    if (e.key === "r" || e.key === "R") turn();
    else if (e.key === "Escape" && holding) {
      // put away: it goes back to what you own, off the floor
      holding = null;
      setGhost();
      paintTray();
      e.stopPropagation();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => held.delete(e.code);
  const onBlur = () => held.clear();
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", fpMove);
  canvas.addEventListener("pointerup", fpUp);
  canvas.addEventListener("pointercancel", () => (fpDrag = null));
  canvas.addEventListener("contextmenu", (e) => editing && e.preventDefault());
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // ── the tray: furniture, then the room's walls, floor and light ──
  const choiceRow = (label: string, list: string[], current: string, pickIt: (v: string) => void) => {
    const row = document.createElement("div");
    row.className = "trayRow";
    const name = document.createElement("span");
    name.textContent = label;
    row.append(name);
    for (const v of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = v;
      b.setAttribute("aria-pressed", String(v === current));
      b.onclick = () => pickIt(v);
      row.append(b);
    }
    return row;
  };
  const choose = (k: "wall" | "floor" | "light") => (v: string) => {
    layout = { ...layout, [k]: v };
    dress();
    clearTimeout(saveTimer);
    if (!visit) saveTimer = window.setTimeout(() => link.save(layout), 600);
    paintTray();
  };
  function paintTray() {
    const used = new Map<string, number>();
    for (const it of layout.items) used.set(it.p, (used.get(it.p) ?? 0) + 1);
    const pieces = document.createElement("div");
    pieces.className = "trayRow";
    const name = document.createElement("span");
    name.textContent = "furniture";
    pieces.append(
      name,
      ...PIECES.map((p) => {
        const b = document.createElement("button");
        b.type = "button";
        const mine = usable(p, link.owned);
        b.textContent = mine ? p.name : `${p.name} · ${link.price(p.item!)} aura`;
        b.dataset.locked = String(!mine);
        b.disabled = mine && layout.items.length >= CAP;
        b.onclick = () => {
          if (!mine) {
            if (confirm(`buy the ${p.name} for ${link.price(p.item!)} aura?`)) link.buy(p.item!, () => paintTray());
            return;
          }
          holding = { piece: p, r: 0, at: null };
          setGhost();
        };
        const n = used.get(p.id);
        if (n) b.title = `${n} in the room`;
        return b;
      }),
    );
    tray.replaceChildren(pieces, choiceRow("walls", WALLS, layout.wall, choose("wall")), choiceRow("floor", FLOORS, layout.floor, choose("floor")), choiceRow("light", LIGHTS, layout.light, choose("light")));
  }
  const offOwned = link.onOwned(() => editing && paintTray());
  editBtn.onclick = () => {
    editing = !editing;
    editBtn.setAttribute("aria-expanded", String(editing));
    editBtn.textContent = editing ? "done" : "arrange";
    tray.hidden = !editing;
    hint.textContent = editing ? "pick a piece and click the floor · r to turn · click a piece to move it · esc to put it away" : HINT;
    grid.visible = editing;
    if (!editing) {
      holding = null;
      setGhost();
    } else paintTray();
    dirty = true;
  };

  // ── drawing: smoothly while you move, slowly when all's still ──
  let raf = 0;
  let lastDraw = 0;
  let lastTick = performance.now();
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const k = Math.min(1, (rates.lowPower ? RENDER_HEIGHT * 0.75 : RENDER_HEIGHT) / h);
    const lw = Math.max(1, Math.round(w * k));
    const lh = Math.max(1, Math.round(h * k));
    renderer.setSize(lw, lh, false);
    look.resize(lw, lh);
    camera.aspect = w / h;
    camera.fov = Math.min(60, 38 / Math.sqrt(Math.min(1, camera.aspect)));
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    walkByHand(dt);
    let moving = me.state !== "idle" && me.state !== "seated";
    me.update(dt, now / 1000);
    for (const p of folk.values()) {
      if (p.state !== "idle" && p.state !== "seated") moving = true;
      p.update(dt, now / 1000);
    }
    const fpNow = fp && !editing;
    if (fpNow) {
      // standing, you face where you look
      if (me.state === "idle") me.yaw = fpYaw + Math.PI;
      me.figure.head.getWorldPosition(eye);
      eye.y += 0.04;
      camera.position.copy(eye);
      lookAt.set(Math.sin(fpYaw) * Math.cos(fpPitch), Math.sin(fpPitch), Math.cos(fpYaw) * Math.cos(fpPitch));
      camera.lookAt(lookAt.subVectors(eye, lookAt));
    } else if (fp) {
      // arranging: back up overhead for now
      camera.position.copy(overhead);
      camera.lookAt(centre);
    }
    me.figure.root.visible = !fpNow;
    if (frontWall.visible !== fpNow) {
      frontWall.visible = rightWall.visible = fpNow;
      renderer.shadowMap.needsUpdate = true;
    }
    tellStep(now);
    if (atDesk && me.state === "seated") {
      atDesk = false;
      link.openLaptop();
    }
    // 30 a second while moving, 10 for breathing and the grain, less with
    // reduced motion; never more than the graphics settings allow
    const cap = document.hasFocus() ? rates.focused : rates.background;
    const gap = Math.max(1000 / cap, moving || dirty || fpNow || tap ? 1000 / 30 : rates.reduceMotion ? 1000 : 100);
    if (now - lastDraw < gap) return;
    if (moving) renderer.shadowMap.needsUpdate = true;
    dirty = false;
    lastDraw = now;
    look.render(camera, now / 1000);
    tap?.(canvas);
  };
  raf = requestAnimationFrame(loop);
  // what the graphics settings say, now and when they change
  const applyRates = () => {
    rates = opts.rates();
    bulb.castShadow = !rates.lowPower;
    renderer.shadowMap.needsUpdate = true;
    resize();
  };
  applyRates();

  return {
    // first person on or off
    setFirstPerson(on: boolean) {
      if (on === fp) return;
      fp = on;
      fpDrag = null;
      if (on) {
        // looking into the room, not out of its open side
        fpYaw = Math.atan2(me.x - centre.x, me.z - centre.z);
        fpPitch = 0.1;
      } else {
        camera.position.copy(overhead);
        camera.lookAt(centre);
      }
      dirty = true;
    },
    // what the camcorder needs: each drawn frame, and the lens's zoom
    lens: {
      canvas,
      tap: (fn: ((c: HTMLCanvasElement) => void) | null) => (tap = fn),
      zoom: (k: number) => {
        camera.zoom = k;
        camera.updateProjectionMatrix();
      },
    },
    // the graphics settings changed
    setRates: applyRates,
    // someone at the door (your room only)
    ring(publicId: string, name: string) {
      ringing = publicId;
      bell.querySelector("span")!.textContent = `${name} is at the door.`;
      bell.hidden = false;
    },
    // what the server says the door is (it's signed in, so there is one)
    setDoor(d: Door) {
      doorSel.value = d;
      doorEl.hidden = !!visit;
    },
    // who's in the room with you (you're in the list too)
    setFolk(list: Folk[], mine: number | null) {
      const keep = new Set<number>();
      for (const f of list) {
        if (f.id === mine) continue;
        keep.add(f.id);
        let p = folk.get(f.id);
        if (!p) {
          p = new Patron(f.look, f.id);
          folk.set(f.id, p);
          scene.add(p.figure.root);
          if (f.pos) p.place(f.pos.x, f.pos.z, f.pos.yaw);
          else p.place(Math.min(W - 0.4, me.x + 0.9), me.z, me.yaw);
        } else p.setLook(f.look);
      }
      for (const [id, p] of folk)
        if (!keep.has(id)) {
          scene.remove(p.figure.root);
          p.dispose();
          folk.delete(id);
        }
      // newcomers learn where you are
      lastSent = null;
      dirty = true;
    },
    // someone else in the room moved, or sat down
    stepOf(id: number, pos: { x: number; z: number; yaw: number; sit?: boolean }) {
      const p = folk.get(id);
      if (!p) return;
      const seat = pos.sit ? seats().find((s) => Math.hypot(s.x - pos.x, s.z - pos.z) < 0.08) : null;
      if (seat) {
        // they sit down from wherever their last steps left them, as they did
        seat.stand = new THREE.Vector2(p.x, p.z);
        p.goTo(seat, []);
      }
      else p.follow(pos.x, pos.z, pos.yaw);
    },
    // the host rearranged while you're visiting
    setLayout(l: Layout) {
      layout = l;
      rebuild();
      standClear();
    },
    // your tapes changed: the shelves fill again
    setShelf(s: Shelf) {
      if (visit) return;
      shelf = s;
      rebuild();
      if (!shelfPanel.hidden) showShelf();
    },
    // your look changed in the wardrobe
    setLook(l: Appearance) {
      me.setLook(l);
      dirty = true;
    },
    leave() {
      cancelAnimationFrame(raf);
      clearTimeout(saveTimer);
      if (!visit) link.save(layout);
      ro.disconnect();
      offOwned();
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      me.dispose();
      for (const p of folk.values()) p.dispose();
      folk.clear();
      scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      disposeTree(placedRoot);
      for (const m of [...made, ...surfaces]) m.dispose();
      look.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      root.remove();
    },
  };
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((x) => {
    if (x instanceof THREE.Mesh) {
      x.geometry.dispose();
      for (const m of [x.material].flat()) m.dispose();
    }
  });
}
