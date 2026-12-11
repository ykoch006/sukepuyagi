// your apartment: a small room at night, seen from one corner like a diorama.
// a place: entered into a host element, everything it made is thrown away on
// leave, so only the place you're in is ever loaded. furniture sits on the
// grid from shared/furniture.ts; the server checks layouts the same way.

import * as THREE from "three";
import { createLook } from "../cafe/look";
import { CAP, PIECE, PIECES, ROOM, cleanLayout, size, usable, type Layout, type Piece, type Placed } from "../../shared/furniture";
import { buildPiece } from "./furniture";

export type HomeLink = {
  load: () => Promise<Layout>;
  save: (layout: Layout) => void;
  owned: (item: string) => boolean;
  price: (item: string) => number;
  buy: (item: string, done: (ok: boolean) => void) => void;
  onOwned: (fn: () => void) => () => void;
};

const C = 0.6; // metres a cell
const W = ROOM.w * C;
const D = ROOM.d * C;
const WALL = 2.6;
const RENDER_HEIGHT = 360;

function texture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = 1) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}
const brick = () =>
  texture(64, 64, (g) => {
    g.fillStyle = "#4a2a24";
    g.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 8; row++)
      for (let col = -1; col < 4; col++) {
        const x = col * 16 + (row % 2) * 8;
        g.fillStyle = ["#8a3e30", "#7d372b", "#934535", "#6f3226"][(row * 7 + col * 3 + 8) % 4];
        g.fillRect(x + 1, row * 8 + 1, 14, 6);
      }
  });
const planks = () =>
  texture(64, 64, (g) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = ["#3b2a22", "#34251e", "#40302a", "#382820"][i % 4];
      g.fillRect(0, i * 8, 64, 8);
      g.fillStyle = "#21170f";
      g.fillRect(0, i * 8 + 7, 64, 1);
      g.fillRect(((i * 23) % 48) + 8, i * 8, 1, 7);
    }
  });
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
        for (let wx = x + 2; wx < x + bw - 2; wx += 4) if (rnd() < 0.22) {
          g.fillStyle = rnd() < 0.8 ? "#e8b860" : "#9ad0e8";
          g.fillRect(wx, wy, 2, 2);
        }
      x += bw + 1;
    }
  });

export async function enterApartment(host: HTMLElement, link: HomeLink, opts: { reduceMotion: boolean }) {
  const root = document.createElement("div");
  root.className = "place";
  root.innerHTML = `<canvas class="canvas" aria-label="your apartment"></canvas>
    <div class="placeBar">
      <button type="button" data-a="edit" aria-expanded="false">furniture</button>
      <span class="placeHint" hidden>click a piece to pick it up · r to turn · esc to put it away</span>
    </div>
    <div class="tray" hidden></div>`;
  // first in the stage, so the café's own controls stay on top
  host.prepend(root);
  const canvas = root.querySelector("canvas")!;
  const tray = root.querySelector<HTMLElement>(".tray")!;
  const editBtn = root.querySelector<HTMLButtonElement>('[data-a="edit"]')!;
  const hint = root.querySelector<HTMLElement>(".placeHint")!;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  const look = createLook(renderer, scene);
  renderer.shadowMap.autoUpdate = false;
  scene.background = new THREE.Color("#0b0a12");
  scene.fog = null;
  scene.traverse((o) => o instanceof THREE.HemisphereLight && ((o.intensity = 0.6), o.color.set("#7a7aa8")));
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  const centre = new THREE.Vector3(W / 2, 0.8, D / 2);
  camera.position.set(W / 2 + 5.4, 5.0, D / 2 + 6.0);
  camera.lookAt(centre);

  // ── the room: a floor slab and two brick walls, open to the camera ──
  const made: { dispose(): void }[] = [];
  const mat = (o: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial(o);
    made.push(m);
    return m;
  };
  const tBrick = brick();
  const tPlanks = planks();
  const tNight = night();
  made.push(tBrick, tPlanks, tNight);
  tBrick.repeat.set(W / 1.2, WALL / 1.2);
  tPlanks.repeat.set(W / 1.2, D / 1.2);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 0.3, D + 0.2), [mat({ color: "#2a1e18" }), mat({ color: "#2a1e18" }), mat({ map: tPlanks }), mat({ color: "#1a120e" }), mat({ color: "#2a1e18" }), mat({ color: "#2a1e18" })]);
  slab.position.set(W / 2, -0.15, D / 2);
  slab.receiveShadow = true;
  scene.add(slab);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, WALL, 0.2), mat({ map: tBrick }));
  backWall.position.set(W / 2, WALL / 2, -0.1);
  backWall.receiveShadow = true;
  const sideMap = tBrick.clone();
  sideMap.repeat.set(D / 1.2, WALL / 1.2);
  sideMap.needsUpdate = true;
  made.push(sideMap);
  const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, WALL, D), mat({ map: sideMap }));
  sideWall.position.set(-0.1, WALL / 2, D / 2);
  sideWall.receiveShadow = true;
  scene.add(backWall, sideWall);
  // a window on the back wall, the city at night behind it
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0), new THREE.MeshBasicMaterial({ map: tNight }));
  made.push(pane.material as THREE.Material);
  pane.position.set(W * 0.62, 1.55, 0.03);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.12, 0.05), mat({ color: "#1c2a26" }));
  frame.position.set(W * 0.62, 1.55, -0.02);
  scene.add(frame, pane);
  // light: a warm bulb in the middle, cool city light through the window
  const bulb = new THREE.PointLight("#ffc890", 6, 7, 1.6);
  bulb.position.set(W / 2, WALL - 0.3, D / 2);
  bulb.castShadow = true;
  bulb.shadow.mapSize.set(512, 512);
  bulb.shadow.bias = -0.002;
  const city = new THREE.SpotLight("#7088c8", 4, 8, 0.8, 0.6, 1.4);
  city.position.set(W * 0.62, 1.6, -0.6);
  city.target.position.set(W * 0.55, 0, D * 0.6);
  scene.add(bulb, city, city.target);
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

  // drawn again only when something changed (see the loop below)
  let dirty = true;
  // ── furniture ──
  let layout: Layout = await link.load();
  const groups = new Map<THREE.Object3D, Placed>();
  const placedRoot = new THREE.Group();
  scene.add(placedRoot);
  const put = (g: THREE.Object3D, it: { p: string; x: number; z: number; r: number }) => {
    const s = size(PIECE.get(it.p)!, it.r);
    g.position.set((it.x + s.w / 2) * C, 0, (it.z + s.d / 2) * C);
    g.rotation.y = (-it.r * Math.PI) / 2;
  };
  function rebuild() {
    for (const g of [...placedRoot.children]) {
      placedRoot.remove(g);
      disposeTree(g);
    }
    groups.clear();
    for (const it of layout.items) {
      const g = buildPiece(PIECE.get(it.p)!, C, lights());
      put(g, it);
      placedRoot.add(g);
      groups.set(g, it);
    }
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  // lamps and signs light the room, the first few only, to stay cheap
  let lit = 0;
  const lights = () => lit++ < 3;
  let saveTimer = 0;
  const changed = () => {
    lit = 0;
    rebuild();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => link.save(layout), 600);
  };
  rebuild();

  // ── arranging: hold a piece, move it over the grid, click to set it down ──
  let editing = false;
  let holding: { piece: Piece; r: number; at: { x: number; z: number } | null } | null = null;
  let ghost: THREE.Object3D | null = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const fits = (it: Placed) => cleanLayout({ items: [...layout.items, it] }, link.owned).items.length === layout.items.length + 1;
  function setGhost() {
    if (ghost) {
      scene.remove(ghost);
      disposeTree(ghost);
      ghost = null;
    }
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
    dirty = true;
  }
  const pointAt = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const cellUnder = () => {
    const hit = ray.intersectObject(floor)[0];
    if (!hit || !holding) return null;
    const s = size(holding.piece, holding.r);
    const x = Math.min(ROOM.w - s.w, Math.max(0, Math.floor(hit.point.x / C - s.w / 2 + 0.5)));
    const z = Math.min(ROOM.d - s.d, Math.max(0, Math.floor(hit.point.z / C - s.d / 2 + 0.5)));
    return { x, z };
  };
  const onMove = (e: PointerEvent) => {
    if (!holding) return;
    pointAt(e);
    const at = cellUnder();
    if (at && (at.x !== holding.at?.x || at.z !== holding.at?.z)) {
      holding.at = at;
      setGhost();
    }
  };
  const onDown = (e: PointerEvent) => {
    if (!editing) return;
    pointAt(e);
    if (e.button === 2 && holding) {
      e.preventDefault();
      return turn();
    }
    if (holding) {
      const at = cellUnder();
      if (!at) return;
      const it = { p: holding.piece.id, ...at, r: holding.r };
      if (!fits(it)) return;
      layout = { items: [...layout.items, it] };
      holding = null;
      setGhost();
      changed();
      paintTray();
      return;
    }
    // pick up what's under the pointer
    const hit = ray.intersectObjects(placedRoot.children, true)[0];
    if (!hit) return;
    let g: THREE.Object3D | null = hit.object;
    while (g && !groups.has(g)) g = g.parent;
    const it = g && groups.get(g);
    if (!it) return;
    layout = { items: layout.items.filter((x) => x !== it) };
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
  const onKey = (e: KeyboardEvent) => {
    if (!editing || (e.target as HTMLElement)?.closest?.("input, textarea")) return;
    if (e.key === "r" || e.key === "R") turn();
    else if (e.key === "Escape" && holding) {
      // put away: it goes back to what you own, off the floor
      holding = null;
      setGhost();
      paintTray();
      e.stopPropagation();
    }
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("contextmenu", (e) => editing && e.preventDefault());
  window.addEventListener("keydown", onKey, true);

  function paintTray() {
    const used = new Map<string, number>();
    for (const it of layout.items) used.set(it.p, (used.get(it.p) ?? 0) + 1);
    tray.replaceChildren(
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
  }
  const offOwned = link.onOwned(paintTray);
  editBtn.onclick = () => {
    editing = !editing;
    editBtn.setAttribute("aria-expanded", String(editing));
    tray.hidden = hint.hidden = !editing;
    grid.visible = editing;
    if (!editing) {
      holding = null;
      setGhost();
    } else paintTray();
    dirty = true;
  };

  // ── drawing: only when something changed, plus a slow tick for the grain ──
  let raf = 0;
  let lastDraw = 0;
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const k = Math.min(1, RENDER_HEIGHT / h);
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
    const idle = opts.reduceMotion ? Infinity : 250;
    if (!dirty && now - lastDraw < idle) return;
    dirty = false;
    lastDraw = now;
    look.render(camera, now / 1000);
  };
  raf = requestAnimationFrame(loop);

  return {
    leave() {
      cancelAnimationFrame(raf);
      clearTimeout(saveTimer);
      link.save(layout);
      ro.disconnect();
      offOwned();
      window.removeEventListener("keydown", onKey, true);
      scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      disposeTree(placedRoot);
      for (const m of made) m.dispose();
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
