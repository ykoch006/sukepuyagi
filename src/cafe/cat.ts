// yuumi, the café cat. wanders between favourite spots, sits, washes, and
// naps, now and then up on the window bar. where it goes is worked out from
// the clock, so everyone in the room sees it in the same place without the
// server having to say. click it to give it a pet.

import * as THREE from "three";

type Nav = { find: (a: THREE.Vector2, b: THREE.Vector2) => THREE.Vector2[]; walkable: (x: number, z: number) => boolean };
// where it likes to be: on the floor, or up on something (y), reached from the floor point beside it
type Spot = { x: number; z: number; y?: number; from?: [number, number] };

const SLOT = 50; // seconds at each spot, walk included
const SPEED = 0.55;
const HOP = 0.45;

const SPOTS: Spot[] = [
  { x: -0.9, z: 1.0 },
  { x: 1.4, z: 0.8 },
  { x: -3.9, z: 2.8 },
  { x: 4.6, z: -2.2 },
  { x: -3.6, z: -2.9 },
  { x: 5.0, z: 1.9 },
  { x: 0.1, z: 3.1 },
  { x: -1.0, z: -1.6 },
  { x: -3.15, z: 4.25, y: 1.05, from: [-3.15, 3.55] },
  { x: 1.65, z: 4.25, y: 1.05, from: [1.65, 3.55] },
];

function hash(n: number) {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function model() {
  const root = new THREE.Group();
  const fur = new THREE.MeshLambertMaterial({ color: "#d88a48", flatShading: true });
  const cream = new THREE.MeshLambertMaterial({ color: "#f2e2c8", flatShading: true });
  const dark = new THREE.MeshLambertMaterial({ color: "#2a2018" });
  const pink = new THREE.MeshLambertMaterial({ color: "#e89a9a" });
  const body = new THREE.Group();
  root.add(body);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 3, 8).rotateX(Math.PI / 2), fur);
  torso.position.y = 0.16;
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.16, 3, 8).rotateX(Math.PI / 2), cream);
  belly.position.set(0, 0.125, 0.01);
  body.add(torso, belly);
  const head = new THREE.Group();
  head.position.set(0, 0.26, 0.17);
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.085, 1), fur);
  skull.scale.set(1.1, 0.95, 1);
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), cream);
  muzzle.position.set(0, -0.025, 0.065);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 4), pink);
  nose.position.set(0, -0.01, 0.1);
  head.add(skull, muzzle, nose);
  for (const k of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 4), fur);
    ear.position.set(k * 0.05, 0.08, -0.005);
    ear.rotation.z = -k * 0.25;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), dark);
    eye.position.set(k * 0.035, 0.015, 0.075);
    eye.scale.y = 1.3;
    head.add(ear, eye);
  }
  body.add(head);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[-0.05, 0.11], [0.05, 0.11], [-0.05, -0.11], [0.05, -0.11]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.12, 6).translate(0, -0.06, 0), x < 0 && z > 0 ? cream : fur);
    leg.position.set(x, 0.12, z);
    body.add(leg);
    legs.push(leg);
  }
  // the tail: a chain of segments, so it can curl and swish
  const tail: THREE.Group[] = [];
  let parent: THREE.Object3D = body;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? 0.18 : 0, i === 0 ? -0.17 : -0.045);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.05, 5).rotateX(Math.PI / 2).translate(0, 0, -0.022), i === 5 ? cream : fur);
    seg.add(m);
    parent.add(seg);
    tail.push(seg);
    parent = seg;
  }
  root.traverse((o) => {
    o.castShadow = true;
  });
  return { root, body, head, legs, tail, torso };
}

export function createCat(nav: Nav) {
  const m = model();
  const spots = SPOTS.filter((s) => nav.walkable(s.from?.[0] ?? s.x, s.from?.[1] ?? s.z));
  const spotFor = (n: number) => spots[hash(n) % spots.length];
  const ground = (s: Spot) => new THREE.Vector2(s.from?.[0] ?? s.x, s.from?.[1] ?? s.z);
  // the path for a slot, worked out once
  const paths = new Map<number, { pts: THREE.Vector2[]; len: number; spot: Spot; prev: Spot; mood: number }>();
  const plan = (n: number) => {
    let p = paths.get(n);
    if (p) return p;
    const prev = spotFor(n - 1);
    let spot = spotFor(n);
    if (spot === prev) spot = spots[(spots.indexOf(spot) + 1) % spots.length];
    const route = nav.find(ground(prev), ground(spot));
    const pts = [ground(prev), ...route];
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
    p = { pts, len, spot, prev, mood: hash(n * 7 + 3) % 3 };
    paths.set(n, p);
    if (paths.size > 4) paths.delete(paths.keys().next().value!);
    return p;
  };

  let petUntil = 0;
  const hearts: { m: THREE.Sprite; t: number }[] = [];
  const heartTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const g = c.getContext("2d")!;
    g.fillStyle = "#e85a6a";
    for (const [x, y, w] of [[3, 4, 4], [9, 4, 4], [2, 6, 12], [3, 9, 10], [5, 11, 6], [7, 13, 2]]) g.fillRect(x, y, w, 2);
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    return t;
  })();

  const update = (now: number) => {
    const t = now / 1000;
    const n = Math.floor(t / SLOT);
    const into = t - n * SLOT;
    const p = plan(n);
    const fromHigh = p.prev.y !== undefined;
    // down off a perch first, then walk, then up onto one
    const down = fromHigh ? HOP : 0;
    const walkT = p.len / SPEED;
    let x: number, z: number, y = 0, yaw = m.root.rotation.y, walking = false;
    if (into < down) {
      const k = into / down;
      x = THREE.MathUtils.lerp(p.prev.x, p.pts[0].x, k);
      z = THREE.MathUtils.lerp(p.prev.z, p.pts[0].y, k);
      y = THREE.MathUtils.lerp(p.prev.y!, 0, k) + Math.sin(k * Math.PI) * 0.15;
      yaw = Math.atan2(p.pts[0].x - p.prev.x, p.pts[0].y - p.prev.z);
    } else if (into < down + walkT) {
      let d = (into - down) * SPEED;
      let i = 1;
      while (i < p.pts.length - 1 && d > p.pts[i].distanceTo(p.pts[i - 1])) d -= p.pts[i].distanceTo(p.pts[i - 1]), i++;
      const a = p.pts[i - 1];
      const b = p.pts[Math.min(i, p.pts.length - 1)];
      const seg = a.distanceTo(b) || 1;
      const k = Math.min(1, d / seg);
      x = a.x + (b.x - a.x) * k;
      z = a.y + (b.y - a.y) * k;
      if (seg > 0.01) yaw = Math.atan2(b.x - a.x, b.y - a.y);
      walking = true;
    } else {
      const end = p.pts[p.pts.length - 1];
      const s = p.spot;
      if (s.y !== undefined) {
        const k = Math.min(1, (into - down - walkT) / HOP);
        x = THREE.MathUtils.lerp(end.x, s.x, k);
        z = THREE.MathUtils.lerp(end.y, s.z, k);
        y = THREE.MathUtils.lerp(0, s.y, k) + Math.sin(k * Math.PI) * 0.25;
        if (k < 1) yaw = Math.atan2(s.x - end.x, s.z - end.y);
      } else {
        x = end.x;
        z = end.y;
      }
    }
    m.root.position.set(x, y, z);
    // turn smoothly
    const dy = Math.atan2(Math.sin(yaw - m.root.rotation.y), Math.cos(yaw - m.root.rotation.y));
    m.root.rotation.y += dy * 0.15;

    // what it's doing: walking, or settled (sitting up, washing, or asleep)
    const settled = !walking && into > down + walkT + HOP;
    const mood = petUntil > now ? 0 : p.mood;
    const stride = walking ? Math.sin(t * 9) : 0;
    m.legs.forEach((leg, i) => (leg.rotation.x = stride * 0.5 * (i % 2 === (i < 2 ? 0 : 1) ? 1 : -1)));
    const asleep = settled && mood === 2;
    const sitting = settled && mood !== 2;
    // sitting: haunches down, front up. asleep: low and curled, head down
    m.body.rotation.x = sitting ? -0.45 : 0;
    m.body.position.y = asleep ? -0.07 : sitting ? -0.02 : 0;
    m.body.position.z = sitting ? -0.05 : 0;
    m.legs.forEach((leg, i) => (leg.visible = !asleep && !(sitting && i >= 2)));
    m.head.rotation.x = asleep ? 0.5 : sitting ? 0.45 + (mood === 1 ? Math.max(0, Math.sin(t * 4)) * 0.4 : 0) : Math.sin(t * 9) * 0.05;
    m.head.rotation.y = asleep ? 0.6 : mood === 0 && settled ? Math.sin(t * 0.4) * 0.5 : 0;
    // the tail swishes when awake, wraps round when asleep
    m.tail.forEach((seg, i) => {
      seg.rotation.x = asleep ? 0.05 : walking ? -0.15 : i === 0 ? 0.6 : -0.1;
      seg.rotation.y = asleep ? 0.5 : Math.sin(t * (walking ? 3 : 1.5) - i * 0.6) * (sitting ? 0.25 : 0.15);
    });
    // breathing
    m.torso.scale.y = 1 + Math.sin(t * (asleep ? 1.4 : 2.4)) * 0.03;

    // hearts from a pet, floating up
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i];
      const age = Math.max(0, (now - h.t) / 1000);
      h.m.position.set(m.root.position.x + Math.sin(age * 3 + i) * 0.05, m.root.position.y + 0.45 + age * 0.35, m.root.position.z);
      h.m.material.opacity = Math.max(0, 1 - age / 1.6);
      if (age > 1.6) {
        h.m.removeFromParent();
        h.m.material.dispose();
        hearts.splice(i, 1);
      }
    }
  };

  // a pet: a few hearts, and it stops to enjoy it for a bit
  const pet = (scene: THREE.Scene) => {
    const now = Date.now();
    petUntil = now + 6000;
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthWrite: false }));
      s.scale.setScalar(0.09);
      scene.add(s);
      hearts.push({ m: s, t: now + i * 220 });
    }
  };

  // a box round it for clicking
  const pick = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.5).translate(0, 0.2, 0), new THREE.MeshBasicMaterial({ visible: false }));
  m.root.add(pick);

  return { root: m.root, pick, update, pet, name: "yuumi" };
}
