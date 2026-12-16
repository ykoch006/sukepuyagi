import * as THREE from "three";
import { createLook } from "./look";
import { applySky } from "./sky";
import { createCat } from "./cat";
import { buildRoom, floorAt, GATES, inGate, levelAt, ROOM, type Seat } from "./room";
import { createNav } from "./nav";
import { buildRain } from "./rain";
import { createCameraRig } from "./camera";
import { Patron } from "./patron";
import { disposeDrink, drinkModel, isDrink } from "./drinks";
import type { Appearance, Sticker } from "./character";
import { loadLook } from "./wardrobe";

export type ViewMode = "room" | "seat";
export type Status = {
  // about: on your feet, walking around by hand
  phase: "arriving" | "walking" | "seated" | "about";
  seat: string | null;
  view: ViewMode;
};

const RENDER_HEIGHT = 360;
// focused: draw on every display refresh (60, 120, 144…) for smooth motion
const FPS_FOCUSED = Infinity;
// still drawn while you work in another window, just rarely
const FPS_BACKGROUND = 8;
const CLICK_SLOP = 6;
// on foot outside you cover ground faster: it's a long way round the block
export type Station = "counter" | "coffee" | "vending";
const OUTDOOR_PACE = 2.6;

// an indigo happi over cream, a tenugui headband, hair up
const BARISTA: Appearance = { skin: "#e6c8b0", hair: "#2a1a10", coat: "#2a3550", accent: "#e9e2d0", outfit: "haori", hat: "headband", hairStyle: "bun" };

// laptop stickers: tiny pixel drawings with a white die-cut edge, made once each
const stickers = new Map<Sticker, THREE.CanvasTexture>();
function stickerTexture(kind: Sticker) {
  const have = stickers.get(kind);
  if (have) return have;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const shape = () => {
    g.beginPath();
    if (kind === "star") {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 6 : 14;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(16 + Math.cos(a) * r, 17 + Math.sin(a) * r);
      }
    } else if (kind === "heart") {
      g.moveTo(16, 27);
      g.bezierCurveTo(2, 18, 4, 5, 16, 11);
      g.bezierCurveTo(28, 5, 30, 18, 16, 27);
    } else if (kind === "moon") {
      g.arc(16, 16, 12, 0.6, Math.PI * 2 - 0.6, false);
      g.arc(21, 13, 9, Math.PI * 2 - 0.9, 0.9, true);
    } else if (kind === "flower") {
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5;
        g.moveTo(16 + Math.cos(a) * 7 + 6, 16 + Math.sin(a) * 7);
        g.arc(16 + Math.cos(a) * 7, 16 + Math.sin(a) * 7, 6, 0, Math.PI * 2);
      }
    } else {
      // cat: a round head with two ears
      g.arc(16, 18, 10, 0, Math.PI * 2);
      g.moveTo(7, 14);
      g.lineTo(8, 3);
      g.lineTo(15, 9);
      g.moveTo(25, 14);
      g.lineTo(24, 3);
      g.lineTo(17, 9);
    }
    g.closePath();
  };
  const colour: Record<Sticker, string> = { none: "#000", star: "#f2c14e", heart: "#e8607a", moon: "#e9dcae", flower: "#f29cb8", cat: "#2b2b30" };
  g.lineJoin = "round";
  shape();
  g.strokeStyle = "#f4f0e6";
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = "#f4f0e6";
  g.fill();
  shape();
  g.fillStyle = colour[kind];
  g.fill();
  if (kind === "flower") {
    g.beginPath();
    g.arc(16, 16, 4, 0, Math.PI * 2);
    g.fillStyle = "#f7d774";
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  stickers.set(kind, t);
  return t;
}

export function createCafe(
  canvas: HTMLCanvasElement,
  onStatus: (s: Status) => void,
  onHover: (text: string | null) => void,
  onCarPass: (seconds: number, dir: number) => void = () => {},
  // while editing your look: where you are on screen, in css pixels, for the box round you
  onBox: (box: { left: number; top: number; width: number; height: number } | null) => void = () => {},
  // you clicked your own laptop
  onLaptop: () => void = () => {},
  // walking by hand: where you are now (sent a few times a second while you move)
  onMove: (x: number, z: number, yaw: number, level: number) => void = () => {},
  // you got up from your seat by walking off
  onLeaveSeat: () => void = () => {},
) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 80);
  const look = createLook(renderer, scene);
  // always night
  applySky(scene);
  const room = buildRoom(onCarPass);
  scene.add(room.group);
  const rig = createCameraRig(camera, room.cameraBoxes);
  const nav = createNav(room.navBounds, room.obstacles);
  // the gallery over the listening corner and tatami room is walked on a grid of its own
  const navUp = createNav(room.deck.bounds, room.deck.obstacles);
  const gate = { low: new THREE.Vector2(GATES.low.x, GATES.low.z), up: new THREE.Vector2(GATES.up.x, GATES.up.z) };
  // a route between two spots on (maybe) different floors: down to the doorway, through it, on
  const route = (from: THREE.Vector2, fromLevel: number, to: THREE.Vector2, toLevel: number) => {
    if (fromLevel === toLevel) return (toLevel ? navUp : nav).find(from, to);
    return fromLevel ? [...navUp.find(from, gate.up), gate.low.clone(), ...nav.find(gate.low, to)] : [...nav.find(from, gate.low), gate.up.clone(), ...navUp.find(gate.up, to)];
  };
  // can they stand here? the doorway counts from either floor
  const canStand = (x: number, z: number, level: number) => inGate(x, z) || (level ? navUp : nav).walkable(x, z);
  // yuumi, the café cat
  const cat = createCat(nav);
  scene.add(cat.root);
  let onPet: () => void = () => {};
  let onBoard: (which: "notes" | "records" | "mural") => void = () => {};

  const g = room.garden;
  const rains = [
    // the lane is narrow and walled in, so rain only needs to fill the gap
    buildRain({ x0: -16, x1: 16, z0: ROOM.z1 + 0.4, z1: ROOM.z1 + 6.1, y0: -0.2, y1: 9 }, 1400, -0.04),
    // the garden is under a sail; only the runoff off its low edge comes down
    buildRain({ x0: g.x0 + 0.1, x1: g.x1, z0: g.z0 + 0.05, z1: g.z0 + 0.3, y0: 0, y1: 2.7 }, 160),
  ];
  for (const r of rains) scene.add(r.object);

  const taken = new Map<number, Patron>();
  const patrons: Patron[] = [];
  const laptops = new Map<Patron, THREE.Group>();

  const you = new Patron(loadLook(), 3.1);
  you.floor = floorAt;
  you.levelAt = levelAt;
  you.place(room.entrance.x, room.entrance.y, Math.PI);
  scene.add(you.figure.root);
  patrons.push(you);


  const barista = new Patron(BARISTA, 77);
  barista.place(room.barista.x, room.barista.z, 0);
  // up on the platform behind the counter
  barista.y = room.barista.y;
  barista.figure.root.scale.setScalar(1.08);
  scene.add(barista.figure.root);
  patrons.push(barista);

  // your screen glows in your wallpaper's colour
  let screenTint = "#cfe0ff";
  function setLaptop(p: Patron, seat: Seat | null, glow: boolean) {
    const old = laptops.get(p);
    if (old) {
      scene.remove(old);
      old.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    laptops.delete(p);
    if (!seat) return;
    const g = new THREE.Group();
    const shell = new THREE.MeshLambertMaterial({ color: p.look.laptop ?? "#3b3e45", flatShading: true });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.22), shell);
    base.position.y = 0.008;
    g.add(base);
    // screen hinged at the far edge, facing back toward the sitter
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.015, 0.11);
    hinge.rotation.x = -0.32;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.21, 0.01), shell);
    lid.position.set(0, 0.105, 0);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.18), new THREE.MeshBasicMaterial({ color: glow ? screenTint : "#8ea3c4" }));
    screen.position.set(0, 0.105, -0.006);
    screen.rotation.y = Math.PI;
    hinge.add(lid, screen);
    // a sticker on the back of the lid, for the room to see
    const sticker = p.look.sticker && p.look.sticker !== "none" ? stickerTexture(p.look.sticker) : null;
    if (sticker) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.075), new THREE.MeshLambertMaterial({ map: sticker, transparent: true, alphaTest: 0.5 }));
      s.position.set(0.06, 0.125, 0.0056);
      hinge.add(s);
    }
    g.add(hinge);
    if (glow) {
      const l = new THREE.PointLight(screenTint, 0.8, 1.4, 2);
      l.position.set(0, 0.2, -0.15);
      g.add(l);
    }
    g.position.copy(seat.desk);
    g.rotation.y = seat.yaw;
    g.traverse((o) => (o.castShadow = true));
    scene.add(g);
    laptops.set(p, g);
  }

  // ── other people, as the server reports them ──
  const peers = new Map<number, Patron>();
  const door = () => new THREE.Vector2(room.entrance.x, room.entrance.y);
  const seatById = (id: number | null) => (id === null ? null : (room.seats[id] ?? null));
  const freeSeatOf = (p: Patron) => {
    for (const [id, who] of taken) if (who === p) taken.delete(id);
  };
  const dropPeer = (p: Patron) => {
    setLaptop(p, null, false);
    p.dispose();
    const i = patrons.indexOf(p);
    if (i >= 0) patrons.splice(i, 1);
  };
  // arriving: in through the door and over to their seat. already here: just there.
  const addPeer = (id: number, look: Appearance, seatId: number | null, arriving: boolean) => {
    removePeer(id, false);
    const p = new Patron(look, id * 31.7);
    p.floor = floorAt;
    p.levelAt = levelAt;
    const seat = seatById(seatId);
    // a seat you or a regular hold locally can't be shared; they stand by the door instead
    const free = seat && !taken.has(seat.id) ? seat : null;
    if (free && !arriving) {
      p.place(free.stand.x, free.stand.y, free.yaw, free.level ?? 0);
      p.goTo(free, []);
    } else {
      // stand a little apart from anyone else at the door
      const k = peers.size;
      p.place(room.entrance.x + ((k % 3) - 1) * 0.35, room.entrance.y - 0.3 - Math.floor(k / 3) * 0.35, Math.PI);
      if (free) p.goTo(free, route(p.standPoint, p.standLevel, free.stand, free.level ?? 0));
    }
    if (free) taken.set(free.id, p);
    scene.add(p.figure.root);
    patrons.push(p);
    peers.set(id, p);
  };
  // leaving: they walk out of the door, unless it's all at once (lost connection)
  const removePeer = (id: number, walkOut = true) => {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    freeSeatOf(p);
    setLaptop(p, null, false);
    if (!walkOut) return dropPeer(p);
    // dropped after this frame's update loop, which is iterating the patron list
    p.walkTo(route(p.standPoint, p.standLevel, door(), 0), () => queueMicrotask(() => dropPeer(p)));
  };
  const peerSeat = (id: number, seatId: number | null) => {
    const p = peers.get(id);
    if (!p) return;
    freeSeatOf(p);
    setLaptop(p, null, false);
    const seat = seatById(seatId);
    if (seat && !taken.has(seat.id)) {
      taken.set(seat.id, p);
      p.goTo(seat, route(p.standPoint, p.standLevel, seat.stand, seat.level ?? 0));
    } else p.walkTo([]);
  };
  // you held a seat while offline that someone else had: you get up
  const standUp = () => {
    if (!you.seat) return;
    taken.delete(you.seat.id);
    setLaptop(you, null, false);
    you.walkTo([]);
    wasSeated = false;
  };

  // ── snow: flakes in a box that travels with the camera, each wrapping round
  // inside it, so it's always snowing wherever you look outdoors ──
  const FLAKES = 4500;
  const SNOW = { w: 70, h: 30 };
  const flakePos = new Float32Array(FLAKES * 3);
  const flakeSeed = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES; i++) {
    flakeSeed[i * 3] = Math.random() * SNOW.w;
    flakeSeed[i * 3 + 1] = Math.random() * SNOW.h;
    flakeSeed[i * 3 + 2] = Math.random() * SNOW.w;
  }
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute("position", new THREE.BufferAttribute(flakePos, 3));
  const snow = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: "#eef0f8", size: 0.07, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false }));
  snow.frustumCulled = false;
  scene.add(snow);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  const fallSnow = (t: number, at: THREE.Vector3, show: boolean) => {
    snow.visible = show;
    if (!show) return;
    const p = flakePos;
    for (let i = 0; i < FLAKES; i++) {
      const sx = flakeSeed[i * 3];
      const sy = flakeSeed[i * 3 + 1];
      const sz = flakeSeed[i * 3 + 2];
      // drifting down at ~1 m/s, swaying a little, a slow wind from the west
      const y = wrap(sy - t * (0.8 + (i % 7) * 0.06), SNOW.h);
      const x = wrap(sx + t * 0.6 + Math.sin(t * 0.7 + i) * 0.4 - at.x, SNOW.w);
      const z = wrap(sz + Math.cos(t * 0.6 + i * 1.3) * 0.4 - at.z, SNOW.w);
      p[i * 3] = at.x + x - SNOW.w / 2;
      p[i * 3 + 1] = at.y + y - SNOW.h / 2;
      p[i * 3 + 2] = at.z + z - SNOW.w / 2;
    }
    flakeGeo.attributes.position.needsUpdate = true;
  };

  // marker over the seat under the pointer
  const marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.07, 0.14, 4).rotateX(Math.PI),
    new THREE.MeshBasicMaterial({ color: "#ffe7c2", fog: false }),
  );
  marker.visible = false;
  scene.add(marker);
  let hovered: Seat | null = null;

  // ── walking by hand: wasd or the arrow keys, relative to the camera ──
  const held = new Set<string>();
  const KEYS: Record<string, [number, number]> = {
    KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
  };
  let movable = true;
  let roamed = false;
  let sentAt = 0;
  let following = false;
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable]");
  const keyDown = (e: KeyboardEvent) => {
    if (!(e.code in KEYS) || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    held.add(e.code);
    if (movable) e.preventDefault();
  };
  const keyUp = (e: KeyboardEvent) => held.delete(e.code);
  const blur = () => held.clear();
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", blur);
  const walkByHand = (dt: number) => {
    let ix = 0;
    let iz = 0;
    if (movable) for (const k of held) [ix, iz] = [ix + KEYS[k][0], iz + KEYS[k][1]];
    const moving = ix !== 0 || iz !== 0;
    if (!moving && !you.walkingByHand) return;
    if (moving && you.seat) {
      // walking off: the seat's free again
      taken.delete(you.seat.id);
      setLaptop(you, null, false);
      wasSeated = false;
      onLeaveSeat();
    }
    const yaw = rig.view.yaw;
    // the camera looks along -(sin yaw, cos yaw); right is a quarter turn from that
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    you.steer(fx * iz + -fz * ix, fz * iz + fx * ix, dt, (x, z) => canStand(x, z, you.level));
    if (!you.walkingByHand && moving) return; // still getting up
    roamed = true;
    following = true;
    const now = performance.now();
    if (!moving || now - sentAt > 100) {
      sentAt = now;
      onMove(you.x, you.z, you.yaw, you.level);
    }
  };

  // where someone else is standing
  const peerPos = (id: number, x: number, z: number, yaw: number, level = 0) => {
    const p = peers.get(id);
    if (!p) return;
    if (p.seat) freeSeatOf(p);
    setLaptop(p, null, false);
    p.follow(x, z, yaw, level);
  };

  // ── state ──
  let view: ViewMode = "room";
  let wasSeated = false;
  let lastStatus = "";
  const status = () => {
    const phase: Status["phase"] = you.state === "seated" ? "seated" : you.seat ? "walking" : roamed ? "about" : "arriving";
    const s: Status = { phase, seat: you.seat?.label ?? null, view };
    const key = JSON.stringify(s);
    if (key === lastStatus) return;
    lastStatus = key;
    onStatus(s);
  };

  // when connected, a seat is asked for and you only walk once the server says
  // it's yours; offline, you just go
  let ask: ((seat: number) => void) | null = null;
  const sitAt = (seat: Seat) => {
    if (taken.has(seat.id) && taken.get(seat.id) !== you) return;
    if (you.seat === seat) return;
    if (ask) ask(seat.id);
    else goSit(seat);
  };
  const goSit = (seat: Seat) => {
    if (you.seat === seat) return;
    following = false;
    const holder = taken.get(seat.id);
    if (holder && holder !== you) return;
    if (you.seat) taken.delete(you.seat.id);
    taken.set(seat.id, you);
    setLaptop(you, null, false);
    you.goTo(seat, route(you.standPoint, you.standLevel, seat.stand, seat.level ?? 0));
    if (view === "seat" && !editing) frameSeat(seat);
  };

  const frameSeat = (seat: Seat) =>
    rig.frame({
      focus: new THREE.Vector3(seat.x, seat.height + 0.55, seat.z),
      yaw: seat.yaw + Math.PI + 0.55,
      pitch: 0.42,
      dist: 2.4,
    });
  const frameRoom = () => rig.frame({ focus: new THREE.Vector3(0, 0.9, 0.2), yaw: Math.PI * 0.3, pitch: 0.5, dist: 8.5 });

  // ── editing your look: face you, keep you framed, draw a box round you ──
  let editing: "side" | "bottom" | null = null;

  // ── drinks: on the table in front of you when seated, in your hand otherwise ──
  const drinks = new Map<Patron, { id: string; obj: THREE.Group }>();
  let making: { until: number; done: () => void; at: Station } | null = null;
  // where you can get a drink: the counter, or one of the machines
  const station = (): Station | null => {
    if (nearCounter()) return "counter";
    for (const m of room.machines) if (Math.hypot(you.x - m.x, you.z - m.z) < 0.9) return m.kind;
    return null;
  };
  const MAKE_SECONDS = 4;
  const holder = new THREE.Vector3();
  function placeDrinks() {
    for (const [p, d] of drinks) {
      if (!patrons.includes(p) || p.look.drink !== d.id) {
        d.obj.removeFromParent();
        disposeDrink(d.obj);
        drinks.delete(p);
      }
    }
    for (const p of patrons) {
      const id = p.look.drink;
      if (!id || !isDrink(id)) continue;
      let d = drinks.get(p);
      if (!d) drinks.set(p, (d = { id, obj: drinkModel(id) }));
      const seat = p.state === "seated" ? p.seat : null;
      if (seat) {
        // beside the laptop, on the sitter's right
        if (d.obj.parent !== scene) scene.add(d.obj);
        d.obj.scale.setScalar(1);
        holder.set(-Math.cos(seat.yaw), 0, Math.sin(seat.yaw)).multiplyScalar(0.24);
        d.obj.position.set(seat.desk.x + holder.x - Math.sin(seat.yaw) * 0.06, seat.desk.y, seat.desk.z + holder.z - Math.cos(seat.yaw) * 0.06);
        d.obj.rotation.set(0, seat.yaw, 0);
      } else {
        // the hand on the side away from the bag
        const arm = p.figure.arms[0];
        if (!arm) continue;
        if (d.obj.parent !== arm) arm.add(d.obj);
        d.obj.scale.setScalar(1.15);
        d.obj.position.set(0.015, -0.25, 0.06);
        d.obj.rotation.set(0, 0, 0);
      }
    }
  }
  // standing by the counter (or sat at it), close enough to order
  const nearCounter = () => you.x > -3.3 && you.x < 2.3 && you.z > -3.1 && you.z < -1.7;
  const editFocus = () => {
    const f = new THREE.Vector3(you.x, you.y + 0.62, you.z);
    // nudge the framing so you sit clear of the panel
    if (editing === "side") {
      const yaw = rig.view.yaw;
      f.x += Math.cos(yaw) * 0.38;
      f.z -= Math.sin(yaw) * 0.38;
    } else if (editing === "bottom") f.y -= 0.42;
    return f;
  };
  const editLook = (layout: "side" | "bottom" | null) => {
    const was = editing;
    editing = layout;
    if (!layout) {
      onBox(null);
      setView(view);
      return;
    }
    if (was) return;
    // face them, from whichever nearby angle has room to stand back
    const focus = new THREE.Vector3(you.x, you.y + 0.62, you.z);
    let best = { yaw: you.yaw + 0.35, room: 0 };
    for (const d of [0.35, -0.35, 0.8, -0.8, 1.3, -1.3, 1.8, -1.8]) {
      const r = rig.room(focus, you.yaw + d, 0.12, 2.2);
      if (r > best.room + 0.05) best = { yaw: you.yaw + d, room: r };
      if (r >= 2.2) break;
    }
    rig.frame({ yaw: best.yaw, pitch: 0.12, dist: 2.2 });
    rig.frame({ focus: editFocus() });
  };
  const corner = new THREE.Vector3();
  const overHead = new THREE.Vector3();
  const placeBox = () => {
    const r = canvas.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const cx of [-0.36, 0.36])
      for (const cy of [-0.02, 1.22])
        for (const cz of [-0.36, 0.36]) {
          corner.set(cx, cy, cz).applyMatrix4(you.figure.root.matrixWorld).project(camera);
          if (corner.z > 1) return onBox(null);
          x0 = Math.min(x0, corner.x);
          x1 = Math.max(x1, corner.x);
          y0 = Math.min(y0, corner.y);
          y1 = Math.max(y1, corner.y);
        }
    onBox({ left: r.left + ((x0 + 1) / 2) * r.width, top: r.top + ((1 - y1) / 2) * r.height, width: ((x1 - x0) / 2) * r.width, height: ((y1 - y0) / 2) * r.height });
  };

  const setView = (v: ViewMode) => {
    view = v;
    if (v === "seat" && you.seat) frameSeat(you.seat);
    else frameRoom();
    status();
  };

  // ── input: drag to look, click a seat to sit, scroll to zoom ──
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const picks = room.seats.map((s) => s.pick);
  let down: { x: number; y: number; id: number } | null = null;
  let moved = 0;
  let pointer: { x: number; y: number } | null = null;
  // every finger or mouse currently pressed, for two-finger pinch zoom
  const pressed = new Map<number, { x: number; y: number }>();
  let pinch: number | null = null;
  const spread = () => {
    const [a, b] = [...pressed.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const seatAt = (x: number, y: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(picks, false)[0];
    return hit ? (hit.object.userData.seat as Seat) : null;
  };

  const onCat = (x: number, y: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(cat.pick, false).length > 0;
  };

  // the pegboard or the record shelf under the pointer
  const boardAt = (x: number, y: number): "notes" | "records" | "mural" | null => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([...room.boardPicks, room.muralPick], false)[0];
    if (!hit || hit.distance > 12) return null;
    if (hit.object === room.muralPick) return "mural";
    return room.boardPicks.indexOf(hit.object) === room.boardPicks.length - 1 ? "records" : "notes";
  };

  const onYourLaptop = (x: number, y: number) => {
    const lap = laptops.get(you);
    if (!lap || you.state !== "seated") return false;
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(lap, true).length > 0;
  };

  const pd = (e: PointerEvent) => {
    pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pressed.size === 2) {
      // a second finger: this is a pinch, not a drag or a tap
      pinch = spread();
      down = null;
      return;
    }
    if (pressed.size > 2) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved = 0;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
  };
  const pm = (e: PointerEvent) => {
    if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY };
    const prev = pressed.get(e.pointerId);
    if (prev) pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch !== null && pressed.size === 2) {
      const d = spread();
      rig.zoom((pinch - d) * 4);
      pinch = d;
      return;
    }
    if (!down || down.id !== e.pointerId || !prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > CLICK_SLOP) rig.orbit(dx, dy);
  };
  const pu = (e: PointerEvent) => {
    pressed.delete(e.pointerId);
    if (pressed.size < 2) pinch = null;
    if (down && down.id === e.pointerId && moved <= CLICK_SLOP) {
      if (onCat(e.clientX, e.clientY)) {
        cat.pet(scene);
        onPet();
      } else if (onYourLaptop(e.clientX, e.clientY)) onLaptop();
      else if (boardAt(e.clientX, e.clientY)) onBoard(boardAt(e.clientX, e.clientY)!);
      else {
        const s = seatAt(e.clientX, e.clientY);
        if (s) sitAt(s);
      }
    }
    if (down?.id === e.pointerId) down = null;
  };
  const cancel = (e: PointerEvent) => {
    pressed.delete(e.pointerId);
    if (pressed.size < 2) pinch = null;
    down = null;
  };
  const leave = () => (pointer = null);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    rig.zoom(e.deltaY);
  };
  canvas.addEventListener("pointerdown", pd);
  canvas.addEventListener("pointermove", pm);
  canvas.addEventListener("pointerup", pu);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("wheel", wheel, { passive: false });

  // something to click that isn't a seat: the cat, the pegboard, the record shelf
  let overThing: string | null = null;
  const updateHover = (time: number) => {
    let thing: string | null = null;
    if (pointer && !down) {
      if (onCat(pointer.x, pointer.y)) thing = `${cat.name} · give it a pet`;
      else {
        const b = boardAt(pointer.x, pointer.y);
        if (b) thing = b === "notes" ? "the pegboard · read and leave notes" : b === "mural" ? "the mural wall · paint on it together" : "records played lately";
      }
    }
    if (thing !== overThing) {
      overThing = thing;
      if (thing) {
        hovered = null;
        canvas.style.cursor = "pointer";
        onHover(thing);
        marker.visible = false;
        return;
      }
      canvas.style.cursor = "";
      onHover(null);
    }
    if (thing) return;
    const s = pointer && !down ? seatAt(pointer.x, pointer.y) : null;
    if (s !== hovered) {
      hovered = s;
      const who = s ? taken.get(s.id) : undefined;
      canvas.style.cursor = s ? (who && who !== you ? "not-allowed" : "pointer") : "";
      onHover(s ? (who === you ? `${s.label} · yours` : who ? `${s.label} · taken` : s.label) : null);
    }
    const free = hovered && !taken.has(hovered.id);
    marker.visible = !!free;
    if (hovered && free) marker.position.set(hovered.x, hovered.height + 1.35 + Math.sin(time * 3) * 0.04, hovered.z);
    marker.rotation.y = time * 1.5;
  };

  // ── sizing: render small, scale up crisp ──
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const k = Math.min(1, RENDER_HEIGHT / h);
    const lw = Math.max(1, Math.round(w * k));
    const lh = Math.max(1, Math.round(h * k));
    renderer.setSize(lw, lh, false);
    look.resize(lw, lh);
    camera.aspect = w / h;
    camera.fov = Math.min(75, 55 / Math.sqrt(Math.min(1, camera.aspect)));
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // ── loop ──
  // how often to draw: settings (and low power) can lower both
  let fpsFocused = FPS_FOCUSED;
  let fpsBackground = FPS_BACKGROUND;
  let frames = 0;
  let frameWindow = performance.now();
  let fpsMeasured = 0;
  let raf = 0;
  let last = performance.now();
  let pending = 0;
  let clock = 0;
  let shadowAge = Infinity;
  renderer.shadowMap.autoUpdate = false;
  // picture in picture copies each frame out; hidden tabs get no animation
  // frames, so while it's open a slow timer draws instead
  let afterFrame: ((canvas: HTMLCanvasElement) => void) | null = null;
  // the camcorder's look at each frame
  let tap: ((canvas: HTMLCanvasElement) => void) | null = null;
  // first person: the camera behind your eyes, your own figure out of the way.
  // the wardrobe and leaning in to the laptop still use the orbit camera
  let fp = false;
  let leaning = false;
  let fpYawSent = 0;
  const eye = new THREE.Vector3();
  const fpNow = () => fp && !editing && !leaning;
  let hiddenTimer = 0;
  let paused = false;
  const frame = (now: number) => {
    if (paused) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
    pending += (now - last) / 1000;
    last = now;
    const fps = document.hasFocus() ? fpsFocused : fpsBackground;
    if (fps !== Infinity && pending < 1 / fps - 0.002) return;
    frames++;
    if (now - frameWindow > 2000) {
      fpsMeasured = Math.round((frames * 1000) / (now - frameWindow));
      frames = 0;
      frameWindow = now;
    }
    // throttled tabs hand us long gaps: catch up in small steps so walks keep real time
    const dt = Math.min(2, pending);
    pending = 0;
    for (let left = dt; left > 1e-4; left -= 0.1) {
      const step = Math.min(0.1, left);
      clock += step;
      for (const p of patrons) {
        // outside (the street, the roads, the car park) everyone walks quicker
        p.pace = p.z > ROOM.z1 + 0.3 || p.x > ROOM.x1 + 8 ? OUTDOOR_PACE : 1;
        p.update(step, clock);
      }
    }
    // the barista turns now and then, as if moving between the machine and the counter;
    // making your drink they turn to the back bar, then round to hand it over
    if (making) {
      const left = making.until - clock;
      if (making.at === "counter") barista.yaw = left > 1 ? Math.PI : Math.atan2(you.x - barista.x, you.z - barista.z);
      else barista.yaw = Math.sin(clock * 0.15) * 0.9;
      barista.busy = making.at === "counter" ? 1 : 0;
      if (left <= 0) {
        const done = making.done;
        making = null;
        done();
      }
    } else {
      barista.yaw = Math.sin(clock * 0.15) * 0.9;
      barista.busy = 2;
    }
    placeDrinks();

    const seated = you.state === "seated";
    if (seated && !wasSeated && you.seat) {
      setLaptop(you, you.seat, true);
      if (view === "room" && !editing) setView("seat");
    }
    wasSeated = seated;
    // other people get a laptop once they've sat down
    for (const p of peers.values()) {
      const has = laptops.has(p);
      const wants = p.state === "seated" && !!p.seat && !p.look.held;
      if (wants && !has) setLaptop(p, p.seat, false);
      else if (!wants && has) setLaptop(p, null, false);
    }
    // filming at a table: the laptop's put away so the camcorder has room, back when it's down
    if (seated && you.seat && !editing) {
      const has = laptops.has(you);
      if (you.look.held && has) setLaptop(you, null, false);
      else if (!you.look.held && !has) setLaptop(you, you.seat, true);
    }

    for (const r of rains) r.update(Math.min(dt, 0.1));
    if (fpNow()) {
      you.figure.head.getWorldPosition(eye);
      rig.firstPerson(eye.setY(eye.y + 0.04));
      // standing, you turn to where you look (and others see you turn)
      if (you.state === "idle" && !you.seat) {
        you.yaw = rig.view.yaw + Math.PI;
        const now = performance.now();
        if (Math.abs(Math.sin((you.yaw - fpYawSent) / 2)) > 0.08 && now - sentAt > 200) {
          sentAt = now;
          fpYawSent = you.yaw;
          onMove(you.x, you.z, you.yaw, you.level);
        }
      }
    } else rig.firstPerson(null);
    you.figure.root.visible = !fpNow();
    rig.update(Math.min(dt, 0.25));
    // outdoors the view reaches the sky; indoors it stays short for precision
    const outside = camera.position.z > ROOM.z1 + 0.2 || camera.position.x > ROOM.x1 + 7.5 || camera.position.x < ROOM.x0 - 3;
    const [near, far] = outside ? [0.1, 700] : [0.05, 80];
    if (camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    // snowing outdoors (indoors the flakes would come through the ceiling)
    fallSnow(now / 1000, camera.position, outside);
    room.update(clock, camera.position);
    cat.update(Date.now());
    walkByHand(Math.min(dt, 0.1));
    // the camera keeps you in view while you walk about
    if (following && !editing && you.seat === null) rig.frame({ focus: new THREE.Vector3(you.x, you.y + 0.8, you.z) });
    updateHover(clock);
    status();
    // the room is still; only redraw shadows while someone is moving, plus now and then
    shadowAge += dt;
    if (patrons.some((p) => p.state !== "seated" && p.state !== "idle") || shadowAge > 0.5) {
      renderer.shadowMap.needsUpdate = true;
      shadowAge = 0;
    }
    if (editing) rig.frame({ focus: editFocus() });
    look.render(camera, clock);
    afterFrame?.(canvas);
    tap?.(canvas);
    if (editing) placeBox();
  };
  raf = requestAnimationFrame(frame);
  status();

  return {
    // frames a second while focused and in the background (Infinity: every display refresh)
    // away in another place: the café stops drawing altogether until you're back
    pause(on: boolean) {
      paused = on;
      cancelAnimationFrame(raf);
      if (!on) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    onFrame(fn: ((canvas: HTMLCanvasElement) => void) | null) {
      afterFrame = fn;
      clearInterval(hiddenTimer);
      if (fn) hiddenTimer = window.setInterval(() => document.hidden && frame(performance.now()), 250);
    },
    // first person on or off
    setFirstPerson(on: boolean) {
      if (on === fp) return;
      fp = on;
      // looking the way you face
      if (on && !you.seat) rig.frame({ yaw: you.yaw + Math.PI });
      if (!on) setView(view);
    },
    get firstPerson() {
      return fp;
    },
    // what the camcorder needs: each drawn frame, and the lens's zoom
    lens: {
      canvas,
      tap: (fn: ((canvas: HTMLCanvasElement) => void) | null) => (tap = fn),
      zoom: (k: number) => {
        camera.zoom = k;
        camera.updateProjectionMatrix();
      },
    },
    setFrameRates(focused: number, background: number) {
      fpsFocused = focused > 0 ? focused : FPS_FOCUSED;
      fpsBackground = background > 0 ? background : FPS_BACKGROUND;
    },
    // what it's drawing at, measured over the last couple of seconds
    get fpsNow() {
      return fpsMeasured;
    },
    setView,
    editLook,
    setLook: (look: Appearance) => {
      you.setLook(look);
      if (laptops.has(you)) setLaptop(you, you.seat, true);
    },
    setScreenTint: (color: string) => {
      screenTint = color;
      if (laptops.has(you)) setLaptop(you, you.seat, true);
    },
    // lean in to your laptop while it's open
    focusLaptop: (on: boolean) => {
      const seat = you.seat;
      if (!seat || editing) return;
      leaning = on;
      if (on) rig.frame({ focus: new THREE.Vector3(seat.desk.x, seat.desk.y + 0.12, seat.desk.z), yaw: seat.yaw + Math.PI + 0.2, pitch: 0.55, dist: 1.6 });
      else setView(view);
    },
    get seated() {
      return you.state === "seated";
    },
    // straight back to the café door, from wherever you are outside
    goHome: () => {
      if (you.seat) return;
      you.place(room.entrance.x, room.entrance.y - 1.2, Math.PI);
      following = true;
      roamed = true;
      rig.frame({ focus: new THREE.Vector3(you.x, 0.9, you.z), yaw: 0, pitch: 0.45, dist: 6 });
      onMove(you.x, you.z, you.yaw, you.level);
    },
    get away() {
      return you.z > ROOM.z1 + 3 || you.x > ROOM.x1 + 6 || you.x < ROOM.x0 - 1;
    },
    // by the pegboard and the record shelf
    // petting yuumi
    set onPet(fn: () => void) {
      onPet = fn;
    },
    // painting the mural, with this colour (null: stopped): you, or someone else
    setPainting(colour: string | null) {
      you.painting = colour;
    },
    peerAct(id: number, colour: string | null) {
      const p = peers.get(id);
      if (p) p.painting = colour;
    },
    // clicking the pegboard or the record shelf
    set onBoard(fn: (which: "notes" | "records" | "mural") => void) {
      onBoard = fn;
    },
    get nearBoard() {
      const n = room.notesSpot;
      // near the pegboard, or sat in the listening corner under the records
      return (you.seat === null && you.level === 0 && you.y < 1 && Math.hypot(you.x - n.x, you.z - n.z) < 2) || you.seat?.label === "listening corner";
    },
    // the table you're sat at, if it has a notebook
    get table() {
      const l = you.state === "seated" ? you.seat?.label : null;
      return l && room.notebooks.has(l) ? l : null;
    },
    surfaces: () => ({ notebooks: room.notebooks, pegboard: room.pegboard, shelf: room.shelf, mural: room.mural }),
    // by the mural wall, standing or sat near it
    get nearMural() {
      const n = room.muralSpot;
      const at = you.seat ?? you;
      return Math.hypot(at.x - n.x, at.z - n.z) < 3.3;
    },
    get nearCounter() {
      return nearCounter();
    },
    // the counter, the coffee machine, the vending machine, or nowhere to get a drink
    get station() {
      return station();
    },
    get making() {
      return making !== null;
    },
    // ask the barista for a drink; done() runs once it's in your hands
    order: (done: () => void) => {
      if (making) return false;
      const at = station() ?? "counter";
      making = { until: clock + (at === "vending" ? 1.2 : at === "coffee" ? 3 : MAKE_SECONDS), done, at };
      return true;
    },
    sit: (id: number) => room.seats[id] && sitAt(room.seats[id]),
    // ── the network's view of the room ──
    // pass a function to ask the server for seats; null to go back to sitting freely
    setAsk: (fn: ((seat: number) => void) | null) => (ask = fn),
    // the server confirmed your seat
    confirmSeat: (id: number) => {
      const seat = seatById(id);
      if (seat) goSit(seat);
    },
    get yourSeat() {
      return you.seat?.id ?? null;
    },
    // match the server's list; anyone already here in the same seat stays as
    // they are (no flicker after a reconnect). if one of them has your seat, you get up
    setPeers: (list: { id: number; look: Appearance; seat: number | null; pos?: { x: number; z: number; yaw: number; l?: number } | null }[]) => {
      const next = new Map(list.map((p) => [p.id, p]));
      for (const [id, p] of [...peers]) {
        const n = next.get(id);
        if (n && (n.seat ?? null) === (p.seat?.id ?? null)) {
          p.setLook(n.look);
          if (n.seat === null && n.pos) p.place(n.pos.x, n.pos.z, n.pos.yaw, n.pos.l ?? 0);
          next.delete(id);
        } else removePeer(id, false);
      }
      if (you.seat && list.some((p) => p.seat === you.seat!.id && next.has(p.id))) standUp();
      for (const p of next.values()) {
        addPeer(p.id, p.look, p.seat, false);
        // standing somewhere, not in a seat: put them there
        if (p.seat === null && p.pos) peers.get(p.id)?.place(p.pos.x, p.pos.z, p.pos.yaw, p.pos.l ?? 0);
      }
    },
    addPeer: (id: number, look: Appearance) => addPeer(id, look, null, true),
    // the same person on a new connection: keep their figure where it is
    renamePeer: (from: number, to: number, look: Appearance) => {
      const p = peers.get(from);
      if (!p) return addPeer(to, look, null, true);
      peers.delete(from);
      peers.set(to, p);
      p.setLook(look);
    },
    removePeer: (id: number) => removePeer(id),
    peerLook: (id: number, look: Appearance) => {
      const p = peers.get(id);
      if (!p) return;
      p.setLook(look);
      if (laptops.has(p)) setLaptop(p, p.seat, false);
    },
    peerSeat,
    clearPeers: () => {
      for (const id of [...peers.keys()]) removePeer(id, false);
    },
    peerIds: () => [...peers.keys()],
    lookOf: (id: number) => peers.get(id)?.look ?? null,
    // keys move you only while nothing else wants them (laptop, wardrobe)
    setMovable: (on: boolean) => {
      movable = on;
      if (!on) held.clear();
    },
    // someone walking about by hand
    peerPos,
    get peerCount() {
      return peers.size;
    },
    // just above someone's head on screen, in css pixels (null for you); null if out of view
    headAt: (id: number | null) => {
      const p = id === null ? you : peers.get(id);
      if (!p) return null;
      overHead.set(0, 1.25, 0).applyMatrix4(p.figure.root.matrixWorld).project(camera);
      if (overHead.z > 1 || Math.abs(overHead.x) > 1.1 || Math.abs(overHead.y) > 1.1) return null;
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((overHead.x + 1) / 2) * r.width, y: r.top + ((1 - overHead.y) / 2) * r.height };
    },
    debug: { you, room, nav, rig, renderer, peers, sky: () => applySky(scene) },
    get view() {
      return view;
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", pd);
      canvas.removeEventListener("pointermove", pm);
      canvas.removeEventListener("pointerup", pu);
      canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
      look.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
    },
  };
}
