import * as THREE from "three";
import { createLook } from "./look";
import { buildRoom, ROOM, type Seat } from "./room";
import { createNav } from "./nav";
import { buildRain } from "./rain";
import { createCameraRig } from "./camera";
import { Patron } from "./patron";
import { disposeDrink, drinkModel, isDrink } from "./drinks";
import { CAR_KINDS, Car, SPECS, STEP, lightCar, makeBeam, poseCar, streetWorld } from "./drive";
import { buildVehicle } from "./cars/vehicles";
import type { Model } from "./cars/truck";
import type { Appearance, Sticker } from "./character";
import { loadLook } from "./wardrobe";

export type ViewMode = "room" | "seat";
export type Status = {
  // about: on your feet, walking around by hand
  phase: "arriving" | "walking" | "seated" | "about" | "driving";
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
// how far past the road the chase camera may hang (over the pavement)
const SIDEWALK = 1.6;

const BARISTA: Appearance = { skin: "#e6c8b0", hair: "#2a1a10", coat: "#e9e2d0" };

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
  onMove: (x: number, z: number, yaw: number, car: number | null) => void = () => {},
  // you got up from your seat by walking off
  onLeaveSeat: () => void = () => {},
) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "low-power" });
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 80);
  const look = createLook(renderer, scene);
  const room = buildRoom(onCarPass);
  scene.add(room.group);
  const rig = createCameraRig(camera, room.cameraBoxes);
  const nav = createNav(room.navBounds, room.obstacles);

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
    const seat = seatById(seatId);
    // a seat you or a regular hold locally can't be shared; they stand by the door instead
    const free = seat && !taken.has(seat.id) ? seat : null;
    if (free && !arriving) {
      p.place(free.stand.x, free.stand.y, free.yaw);
      p.goTo(free, []);
    } else {
      // stand a little apart from anyone else at the door
      const k = peers.size;
      p.place(room.entrance.x + ((k % 3) - 1) * 0.35, room.entrance.y - 0.3 - Math.floor(k / 3) * 0.35, Math.PI);
      if (free) p.goTo(free, nav.find(p.standPoint, free.stand));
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
    p.walkTo(nav.find(p.standPoint, door()), () => queueMicrotask(() => dropPeer(p)));
  };
  const peerSeat = (id: number, seatId: number | null) => {
    const p = peers.get(id);
    if (!p) return;
    freeSeatOf(p);
    setLaptop(p, null, false);
    const seat = seatById(seatId);
    if (seat && !taken.has(seat.id)) {
      taken.set(seat.id, p);
      p.goTo(seat, nav.find(p.standPoint, seat.stand));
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
    you.steer(fx * iz + -fz * ix, fz * iz + fx * ix, dt, nav.walkable);
    if (!you.walkingByHand && moving) return; // still getting up
    roamed = true;
    following = true;
    const now = performance.now();
    if (!moving || now - sentAt > 100) {
      sentAt = now;
      onMove(you.x, you.z, you.yaw, null);
    }
  };

  // ── the car park's cars, and driving one ──
  const lot = room.town.spaces.map((home, i) => {
    const kind = CAR_KINDS[i % CAR_KINDS.length];
    const model = buildVehicle(kind);
    model.root.traverse((o) => (o.castShadow = true));
    lightCar(model, false);
    const mesh = model.root;
    mesh.position.set(home.x, 0, home.z);
    mesh.rotation.y = home.yaw;
    scene.add(mesh);
    return { home, mesh, model, kind, spec: SPECS[kind] };
  });
  const parkedRect = (i: number) => {
    const h = lot[i].home;
    const { halfW, halfL } = lot[i].spec;
    return { x0: h.x - halfW, x1: h.x + halfW, z0: h.z - halfL, z1: h.z + halfL };
  };
  // other people's cars, out on the road
  const peerCars = new Map<number, { i: number; mesh: THREE.Group; model: Model; car: Car; x: number; z: number; yaw: number }>();
  const carTaken = (i: number) => (driving?.i === i) || [...peerCars.values()].some((c) => c.i === i);
  // the drive game's physics, on the café's streets. buildings, walls and poles
  // are solid; so are parked cars and other people's; whoever's driving isn't
  const world = streetWorld(
    room.town.drivable.slice(0, 4),
    () => [
      ...lot.map((_, i) => i).filter((i) => !carTaken(i)).map(parkedRect),
      ...[...peerCars.values()].map((c) => ({ x0: c.x - 0.9, x1: c.x + 0.9, z0: c.z - 0.9, z1: c.z + 0.9 })),
    ],
    [...room.obstacles, ...room.town.walls],
    room.town.country,
  );
  let acc = 0;
  // the camera trails the car's heading loosely, as in the drive game
  let camYaw = 0;
  const baseFov = camera.fov;
  const { beam, fit: fitBeam } = makeBeam();
  // the beam stays in the scene, dark, when nobody's driving: taking a light out
  // or putting one in makes every material recompile, a visible hitch
  scene.add(beam, beam.target);
  const parkBeam = () => {
    beam.intensity = 0;
    scene.add(beam, beam.target);
  };
  let driving: { i: number; car: Car } | null = null;
  // the nearest free car within reach of you, on foot
  const carNearby = () => {
    if (driving || you.seat) return null;
    let best: number | null = null;
    let bestD = 3.6;
    lot.forEach((c, i) => {
      if (carTaken(i)) return;
      const d = Math.hypot(c.home.x - you.x, c.home.z - you.z);
      if (d < bestD) [best, bestD] = [i, d];
    });
    return best;
  };
  const getIn = () => {
    const i = carNearby();
    if (i === null) return false;
    const h = lot[i].home;
    const car = new Car(lot[i].spec);
    car.placeAt(world, h.x, h.z, h.yaw);
    driving = { i, car };
    camYaw = h.yaw;
    acc = 0;
    fitBeam(lot[i].model.lamp);
    lot[i].model.body.add(beam, beam.target);
    beam.intensity = 18;
    lightCar(lot[i].model, true);
    you.place(h.x, h.z, h.yaw);
    you.figure.root.visible = false;
    following = true;
    roamed = true;
    onMove(h.x, h.z, h.yaw, i);
    return true;
  };
  // out by the driver's door (or wherever there's room); the car goes back to its space
  const getOut = (): boolean => {
    if (!driving) return false;
    const { car, i } = driving;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const tries = [
      [fz * 1.4, -fx * 1.4],
      [-fz * 1.4, fx * 1.4],
      [-fx * 2.3, -fz * 2.3],
      [fx * 2.3, fz * 2.3],
    ];
    const spot = tries.find(([dx, dz]) => nav.walkable(car.x + dx, car.z + dz));
    // out in the country there's nowhere to stand: drive back, or go straight to the café
    if (!spot) return false;
    unlock();
    driving = null;
    const h = lot[i].home;
    lot[i].mesh.position.set(h.x, 0, h.z);
    lot[i].mesh.rotation.y = h.yaw;
    lightCar(lot[i].model, false);
    const parked = new Car(lot[i].spec);
    parked.placeAt(world, h.x, h.z, h.yaw);
    poseCar(lot[i].model, parked);
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    parkBeam();
    you.place(car.x + spot[0], car.z + spot[1], car.yaw);
    you.figure.root.visible = true;
    onMove(you.x, you.z, you.yaw, null);
    return true;
  };
  // the drive game's controls: w/s or the arrows, a/d to steer, space for the handbrake
  const drive = (dt: number) => {
    if (!driving) return;
    const { car, i } = driving;
    const has = (...codes: string[]) => movable && codes.some((c) => held.has(c));
    const input = {
      throttle: (has("KeyW", "ArrowUp") ? 1 : 0) - (has("KeyS", "ArrowDown") ? 1 : 0),
      steer: (has("KeyD", "ArrowRight") ? 1 : 0) - (has("KeyA", "ArrowLeft") ? 1 : 0),
      handbrake: has("Space"),
    };
    // fixed steps, as the drive game takes them
    acc += Math.min(0.1, dt);
    while (acc >= STEP) {
      car.step(STEP, input, world);
      acc -= STEP;
    }
    car.impact = car.landing = 0;
    car.knocked = [];
    poseCar(lot[i].model, car);
    lightCar(lot[i].model, true, car.braking);
    you.place(car.x, car.z, car.yaw);
    you.figure.root.visible = false;
    const now = performance.now();
    if (now - sentAt > 100) {
      sentAt = now;
      onMove(car.x, car.z, car.yaw, i);
    }
  };
  // the drive game's chase camera: further back and higher with speed, looking a
  // little ahead, the view widening as you go
  const chase = (dt: number, car: Car) => {
    const dy = Math.atan2(Math.sin(car.yaw - camYaw), Math.cos(car.yaw - camYaw));
    camYaw += dy * (1 - Math.exp(-dt * 3));
    lookAround += carOrbit;
    carOrbit = 0;
    if (!looking()) lookAround *= Math.exp(-dt * 1.4);
    const view = camYaw + lookAround;
    const speed = car.speed;
    const dist = car.spec.camDist + speed * 0.07;
    const hgt = car.spec.camHeight + speed * 0.03;
    const ahead = 3 * Math.cos(lookAround);
    const focusY = car.y + car.spec.camHeight * 0.27;
    rig.frame({
      focus: new THREE.Vector3(car.x + Math.sin(car.yaw) * ahead, focusY, car.z + Math.cos(car.yaw) * ahead),
      yaw: view + Math.PI,
      pitch: Math.atan2(hgt - focusY, dist + ahead),
      dist: Math.min(dist + ahead, chaseDist(car, dist + ahead, view)),
    });
    const fov = Math.min(baseFov + 18, baseFov + speed * 0.5);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4));
      camera.updateProjectionMatrix();
    }
  };
  // the chase camera comes in closer rather than sit inside a building behind you
  const chaseDist = (car: Car, want: number, view: number) => {
    const bx = -Math.sin(view);
    const bz = -Math.cos(view);
    for (let t = 1.5; t <= want; t += 0.25) {
      const x = car.x + bx * t;
      const z = car.z + bz * t;
      if (room.obstacles.some((o) => o.x1 - o.x0 > 1 && o.z1 - o.z0 > 1 && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1)) return Math.max(2.6, t - 0.6);
      if (room.town.country.contains(x, z)) continue;
      if (!room.town.drivable.some((r) => x > r.x0 - SIDEWALK && x < r.x1 + SIDEWALK && z > r.z0 - SIDEWALK && z < r.z1 + SIDEWALK)) return Math.max(2.6, t - 0.6);
    }
    return want;
  };
  // someone else's car glides to where they say it is
  const movePeerCars = (dt: number) => {
    const k = 1 - Math.exp(-dt * 10);
    for (const [id, c] of peerCars) {
      const p = peers.get(id);
      if (!p) {
        dropPeerCar(id);
        continue;
      }
      p.figure.root.visible = false;
      // glide towards the last reported spot, rolling the wheels as it goes
      const pc = c.car;
      const step = Math.hypot(c.x - pc.x, c.z - pc.z) * k;
      pc.x += (c.x - pc.x) * k;
      pc.z += (c.z - pc.z) * k;
      pc.yaw += Math.atan2(Math.sin(c.yaw - pc.yaw), Math.cos(c.yaw - pc.yaw)) * k;
      pc.y = world.height(pc.x, pc.z);
      pc.frontSpin += step / pc.spec.wheelR;
      pc.rearSpin = pc.frontSpin;
      poseCar(c.model, pc);
      p.place(pc.x, pc.z, pc.yaw);
    }
  };
  const dropPeerCar = (id: number) => {
    const c = peerCars.get(id);
    if (!c) return;
    peerCars.delete(id);
    scene.remove(c.mesh);
    lot[c.i].mesh.visible = true;
    const p = peers.get(id);
    if (p) p.figure.root.visible = true;
  };

  // where someone else is, standing or driving
  const peerPos = (id: number, x: number, z: number, yaw: number, car?: number) => {
    const p = peers.get(id);
    if (!p) return;
    if (p.seat) freeSeatOf(p);
    setLaptop(p, null, false);
    const had = peerCars.get(id);
    if (car !== undefined && lot[car]) {
      // driving: hide them and the parked car, show the car on the road
      if (had && had.i !== car) dropPeerCar(id);
      let c = peerCars.get(id);
      if (!c) {
        const model = buildVehicle(lot[car].kind);
        lightCar(model, true);
        const mesh = model.root;
        mesh.position.set(x, 0, z);
        mesh.rotation.y = yaw;
        scene.add(mesh);
        const pc = new Car(lot[car].spec);
        pc.placeAt(world, x, z, yaw);
        peerCars.set(id, (c = { i: car, mesh, model, car: pc, x, z, yaw }));
        lot[car].mesh.visible = false;
        // you were in it? not any more
        if (driving?.i === car) getOut();
      }
      Object.assign(c, { x, z, yaw });
      return;
    }
    if (had) {
      // just got out: they're standing there
      dropPeerCar(id);
      p.place(x, z, yaw);
      return;
    }
    p.follow(x, z, yaw);
  };

  // ── state ──
  let view: ViewMode = "room";
  let wasSeated = false;
  let lastStatus = "";
  const status = () => {
    const phase: Status["phase"] = driving ? "driving" : you.state === "seated" ? "seated" : you.seat ? "walking" : roamed ? "about" : "arriving";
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
    // park first (the car goes back to its space), then walk over
    if (driving) getOut();
    following = false;
    const holder = taken.get(seat.id);
    if (holder && holder !== you) return;
    if (you.seat) taken.delete(you.seat.id);
    taken.set(seat.id, you);
    setLaptop(you, null, false);
    you.goTo(seat, nav.find(you.standPoint, seat.stand));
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
    if (driving) return null;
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

  const onYourLaptop = (x: number, y: number) => {
    const lap = laptops.get(you);
    if (!lap || you.state !== "seated") return false;
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(lap, true).length > 0;
  };

  // ── looking round the car, as in the drive game: a click (left or right)
  // locks the mouse to the view and moving it swings the camera round the car;
  // esc lets go. touch drags instead. the view eases back behind a moment after
  // the mouse goes still.
  let carOrbit = 0;
  let lookAround = 0;
  let carDrag = false;
  let lastLook = 0;
  const locked = () => document.pointerLockElement === canvas;
  const looking = () => carDrag || (locked() && performance.now() - lastLook < 900);
  const unlock = () => {
    if (locked()) document.exitPointerLock();
    carDrag = false;
    lookAround = 0;
  };
  const noMenu = (e: Event) => {
    if (driving) e.preventDefault();
  };
  canvas.addEventListener("contextmenu", noMenu);

  const pd = (e: PointerEvent) => {
    if (driving) {
      if (e.pointerType === "mouse" && !locked()) {
        try {
          const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
          p?.catch?.(() => {});
        } catch {}
      }
      carDrag = true;
      return;
    }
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
    if (driving) {
      if (locked()) {
        carOrbit -= e.movementX * 0.004;
        lastLook = performance.now();
      } else if (carDrag) carOrbit -= e.movementX * 0.008;
      return;
    }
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
    carDrag = false;
    if (driving) return;
    pressed.delete(e.pointerId);
    if (pressed.size < 2) pinch = null;
    if (down && down.id === e.pointerId && moved <= CLICK_SLOP) {
      if (onYourLaptop(e.clientX, e.clientY)) onLaptop();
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
  const lockedMove = (e: PointerEvent) => {
    if (driving && locked() && e.target !== canvas) pm(e);
  };
  window.addEventListener("pointermove", lockedMove);
  canvas.addEventListener("pointermove", pm);
  canvas.addEventListener("pointerup", pu);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("wheel", wheel, { passive: false });

  const updateHover = (time: number) => {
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
  let raf = 0;
  let last = performance.now();
  let pending = 0;
  let clock = 0;
  let shadowAge = Infinity;
  renderer.shadowMap.autoUpdate = false;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    pending += (now - last) / 1000;
    last = now;
    const fps = document.hasFocus() ? FPS_FOCUSED : FPS_BACKGROUND;
    if (fps !== Infinity && pending < 1 / fps - 0.002) return;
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
      if (left <= 0) {
        const done = making.done;
        making = null;
        done();
      }
    } else barista.yaw = Math.sin(clock * 0.15) * 0.9;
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
      if (p.state === "seated" && !has && p.seat) setLaptop(p, p.seat, false);
      else if (p.state !== "seated" && has) setLaptop(p, null, false);
    }

    for (const r of rains) r.update(Math.min(dt, 0.1));
    rig.update(Math.min(dt, 0.25));
    // outdoors the view reaches the mountains; indoors it stays short for precision
    const outside = camera.position.z > ROOM.z1 + 0.2 || camera.position.x > ROOM.x1 + 7.5 || camera.position.x < ROOM.x0 - 3;
    const [near, far] = outside ? [0.15, 950] : [0.05, 80];
    if (camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    // snowing outdoors (indoors the flakes would come through the ceiling)
    fallSnow(now / 1000, camera.position, outside);
    // the dusk haze thins out in the country, so the hills and mountains show
    if (scene.fog instanceof THREE.Fog) {
      const open = room.town.country.contains(camera.position.x, camera.position.z) ? 1 : 0;
      const k = 1 - Math.exp(-dt * 1.5);
      scene.fog.near += ((open ? 60 : 16) - scene.fog.near) * k;
      scene.fog.far += ((open ? 420 : 55) - scene.fog.far) * k;
    }
    // and never down inside a hill
    const ground = room.town.country.height(camera.position.x, camera.position.z);
    if (camera.position.y < ground + 0.6) {
      camera.position.y = ground + 0.6;
      if (driving) camera.lookAt(driving.car.x, driving.car.y + 1, driving.car.z);
    }
    room.update(clock, camera.position);
    if (driving) {
      drive(dt);
      // a chase camera, behind and a little above
      if (!editing) chase(dt, driving.car);
    } else walkByHand(Math.min(dt, 0.1));
    movePeerCars(Math.min(dt, 0.1));
    // the camera keeps you in view while you walk about
    if (!driving && following && !editing && you.seat === null) rig.frame({ focus: new THREE.Vector3(you.x, you.y + 0.8, you.z) });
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
    if (editing) placeBox();
  };
  raf = requestAnimationFrame(frame);
  status();

  return {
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
      if (on) rig.frame({ focus: new THREE.Vector3(seat.desk.x, seat.desk.y + 0.12, seat.desk.z), yaw: seat.yaw + Math.PI + 0.2, pitch: 0.55, dist: 1.6 });
      else setView(view);
    },
    get seated() {
      return you.state === "seated";
    },
    // driving: get in by a car, out wherever you are
    get canDrive() {
      return carNearby() !== null;
    },
    get driving() {
      return driving !== null;
    },
    toggleDrive: () => (driving ? getOut() : getIn()),
    // straight back to the café door, from wherever you are (the car goes home)
    goHome: () => {
      if (driving) {
        unlock();
        const { i } = driving;
        driving = null;
        const h = lot[i].home;
        const parked = new Car(lot[i].spec);
        parked.placeAt(world, h.x, h.z, h.yaw);
        poseCar(lot[i].model, parked);
        lightCar(lot[i].model, false);
        parkBeam();
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
        you.figure.root.visible = true;
      }
      if (you.seat) return;
      you.place(room.entrance.x, room.entrance.y - 1.2, Math.PI);
      following = true;
      roamed = true;
      rig.frame({ focus: new THREE.Vector3(you.x, 0.9, you.z), yaw: 0, pitch: 0.45, dist: 6 });
      onMove(you.x, you.z, you.yaw, null);
    },
    get away() {
      return driving !== null || you.z > ROOM.z1 + 3 || you.x > ROOM.x1 + 6 || you.x < ROOM.x0 - 1;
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
    // replace everyone with the server's list; if one of them has your seat, you get up
    setPeers: (list: { id: number; look: Appearance; seat: number | null; pos?: { x: number; z: number; yaw: number; car?: number } | null }[]) => {
      for (const id of [...peers.keys()]) removePeer(id, false);
      if (you.seat && list.some((p) => p.seat === you.seat!.id)) standUp();
      for (const p of list) {
        addPeer(p.id, p.look, p.seat, false);
        // standing somewhere, not in a seat: put them there
        if (p.seat === null && p.pos) {
          if (p.pos.car !== undefined) peerPos(p.id, p.pos.x, p.pos.z, p.pos.yaw, p.pos.car);
          else peers.get(p.id)?.place(p.pos.x, p.pos.z, p.pos.yaw);
        }
      }
    },
    addPeer: (id: number, look: Appearance) => addPeer(id, look, null, true),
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
    debug: { you, room, nav, rig, renderer, peers, car: () => driving?.car ?? null },
    get view() {
      return view;
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", pd);
      canvas.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("pointermove", lockedMove);
      unlock();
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
