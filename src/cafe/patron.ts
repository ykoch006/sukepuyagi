import * as THREE from "three";
import { buildFigure, HEAD_Y, type Appearance, type Figure } from "./character";
import type { Seat } from "./room";
import { paintKit, type PaintKit } from "./painting";
import { camcorderModel } from "../camcorder/model";

// the middle of the mural wall in the tatami room, to face while painting
const MURAL = { x: -6.5, z: 0.35 };
const tipAt = new THREE.Vector3();

type State = "idle" | "walk" | "climb" | "seated" | "rise";
type Activity = "type" | "rest" | "glance" | "sip";

const WALK = 1.5;
const CLIMB = 0.4;

// one person in the café: walks a path of waypoints, climbs onto a seat, then
// works there with small idle motions. no input of its own; the café drives it.
export class Patron {
  figure: Figure;
  x = 0;
  z = 0;
  y = 0;
  yaw = 0;
  state: State = "idle";
  // which floor they're on (0 the main one, 1 the gallery over the little rooms),
  // and how the place works that out: flat, one floor, unless it says otherwise
  level = 0;
  levelAt: (x: number, z: number, level: number) => number = (_x, _z, level) => level;
  // the floor's height under a point on a floor
  floor: (x: number, z: number, level: number) => number = () => 0;
  seat: Seat | null = null;

  private path: THREE.Vector2[] = [];
  private speed = 0;
  private phase = 0;
  private t = 0;
  private from = new THREE.Vector3();
  private fromYaw = 0;
  private activity: Activity = "type";
  private activityLeft = 6;
  private glanceYaw = 0;
  // seed offsets this patron's idle cycles; rng drives activity choices
  private seed: number;
  private rng: number;
  private afterRise: (() => void) | null = null;
  // called on reaching the end of a walk that has no seat at the end
  private arrive: (() => void) | null = null;
  // walking by hand (keys), not along a path
  private manual = false;
  // at work behind the counter: 1 making a drink, 2 wiping down between orders
  busy = 0;
  // how brisk the walk is: 1 indoors, faster out on the street
  pace = 1;
  // following someone else's walk: keep stepping briefly between their updates
  private grace = 0;

  look: Appearance;
  // at the mural wall with this colour on the brush (null: not painting)
  painting: string | null = null;
  private kit: PaintKit | null = null;
  // the camcorder, while they're holding one (shared geometry: never disposed with the figure)
  private cam: THREE.Group | null = null;

  constructor(look: Appearance, seed = Math.random() * 1000) {
    this.look = look;
    this.figure = buildFigure(look);
    this.seed = seed;
    this.rng = Math.floor(seed * 7919) % 233280;
  }

  // swap in a newly built figure, keeping where and how they are
  setLook(look: Appearance) {
    // the same look again (a reconnect, a repeat): nothing to rebuild
    if (JSON.stringify(look) === JSON.stringify(this.look)) return;
    this.look = look;
    const old = this.figure;
    // the brush and palette move over to the new figure, not away with the old
    this.kit?.hide();
    this.cam?.removeFromParent();
    const next = buildFigure(look);
    next.root.scale.copy(old.root.scale);
    old.root.parent?.add(next.root);
    disposeFigure(old);
    this.figure = next;
  }

  // take the figure out of the scene and free it
  dispose() {
    this.cam?.removeFromParent();
    this.cam = null;
    disposeFigure(this.figure);
  }

  place(x: number, z: number, yaw: number, level = 0) {
    this.x = x;
    this.z = z;
    this.level = level;
    this.y = this.floor(x, z, level);
    this.yaw = yaw;
    this.state = "idle";
  }

  // walk the route, then climb onto the seat. if already seated, get up first.
  goTo(seat: Seat, route: THREE.Vector2[]) {
    this.manual = false;
    const start = () => {
      this.seat = seat;
      this.arrive = null;
      this.path = route.slice();
      this.state = "walk";
    };
    this.getUp(start);
  }

  // walk somewhere that isn't a seat (standing up first if need be), then call done
  walkTo(route: THREE.Vector2[], done: () => void = () => {}) {
    this.getUp(() => {
      this.seat = null;
      this.arrive = done;
      this.path = route.slice();
      this.state = "walk";
    });
  }

  private getUp(start: () => void) {
    if (this.state === "seated" || this.state === "climb") {
      this.afterRise = start;
      this.from.set(this.x, this.y, this.z);
      this.t = 0;
      this.state = "rise";
    } else start();
  }

  // walk by hand in this direction (world x/z; zero to stop). seated, it stands
  // you up first. free says whether a spot on the floor can be stood on.
  steer(dx: number, dz: number, dt: number, free: (x: number, z: number) => boolean) {
    if (this.state === "seated" || this.state === "climb") {
      this.getUp(() => {});
      return;
    }
    if (this.state === "rise") return;
    this.path = [];
    this.seat = null;
    this.arrive = null;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) {
      if (this.manual) {
        this.manual = false;
        this.state = "idle";
        this.speed = 0;
      }
      return;
    }
    this.manual = true;
    this.state = "walk";
    const ux = dx / len;
    const uz = dz / len;
    this.speed += (WALK * this.pace - this.speed) * Math.min(1, dt * 8);
    const step = this.speed * dt;
    // slide along whatever's in the way instead of stopping dead
    const nx = this.x + ux * step;
    const nz = this.z + uz * step;
    if (free(nx, nz)) {
      this.x = nx;
      this.z = nz;
    } else if (free(nx, this.z)) this.x = nx;
    else if (free(this.x, nz)) this.z = nz;
    this.yaw = lerpAngle(this.yaw, Math.atan2(ux, uz), Math.min(1, dt * 12));
    this.phase += dt * (2.2 + this.speed * 1.55);
  }

  // someone else walking by hand: head for where they last said they were
  follow(x: number, z: number, yaw: number, level = 0) {
    if (this.state === "rise") return;
    // too far to have walked (they jumped, or we just met), or on another floor
    // than the one we have them on (passing the doorway is the only way between): just be there
    if (this.state !== "seated" && this.state !== "climb" && (Math.hypot(x - this.x, z - this.z) > 4 || level !== this.level)) {
      this.place(x, z, yaw, level);
      return;
    }
    this.getUp(() => {
      this.seat = null;
      this.arrive = null;
      this.manual = false;
      this.path = [new THREE.Vector2(x, z)];
      this.state = "walk";
      this.grace = 0.35;
    });
  }

  get walkingByHand() {
    return this.manual;
  }

  // which floor that is
  get standLevel() {
    return this.seat && (this.state === "seated" || this.state === "climb" || this.state === "rise") ? this.seat.level ?? 0 : this.level;
  }

  // where they stand on the floor, for routing from wherever they are now
  get standPoint() {
    if (this.seat && (this.state === "seated" || this.state === "climb" || this.state === "rise")) return this.seat.stand.clone();
    return new THREE.Vector2(this.x, this.z);
  }

  update(dt: number, time: number) {
    if (this.state === "walk" && !this.manual) this.walk(dt);
    // on foot, the feet follow the floor: up steps, down into the listening corner
    if (this.state === "walk") {
      this.level = this.levelAt(this.x, this.z, this.level);
      this.y += (this.floor(this.x, this.z, this.level) - this.y) * Math.min(1, dt * 14);
    }
    else if (this.state === "climb" && this.seat) {
      this.t = Math.min(1, this.t + dt / CLIMB);
      const k = this.t * this.t * (3 - 2 * this.t);
      const s = this.seat;
      this.x = THREE.MathUtils.lerp(this.from.x, s.x, k);
      this.z = THREE.MathUtils.lerp(this.from.z, s.z, k);
      this.y = THREE.MathUtils.lerp(this.from.y, s.height, k) + Math.sin(k * Math.PI) * 0.12;
      this.yaw = lerpAngle(this.fromYaw, s.yaw, Math.min(1, k * 1.6));
      if (this.t >= 1) {
        this.state = "seated";
        this.level = s.level ?? 0;
        this.activity = "type";
        this.activityLeft = 4 + this.rand() * 6;
      }
    } else if (this.state === "rise" && this.seat) {
      this.t = Math.min(1, this.t + dt / CLIMB);
      const k = this.t * this.t * (3 - 2 * this.t);
      const s = this.seat;
      this.x = THREE.MathUtils.lerp(this.from.x, s.stand.x, k);
      this.z = THREE.MathUtils.lerp(this.from.z, s.stand.y, k);
      const ground = this.floor(s.stand.x, s.stand.y, s.level ?? 0);
      this.y = THREE.MathUtils.lerp(this.from.y, ground, k) + Math.sin(k * Math.PI) * 0.1;
      if (this.t >= 1) {
        this.y = ground;
        this.state = "idle";
        this.seat = null;
        const next = this.afterRise;
        this.afterRise = null;
        next?.();
      }
    } else if (this.state === "seated") this.work(dt);

    this.pose(time);
  }

  private walk(dt: number) {
    const target = this.path[0];
    if (!target && this.grace > 0 && !this.seat) {
      // caught up with them: keep the stride going till the next update
      this.grace -= dt;
      this.phase += dt * (2.2 + this.speed * 1.55);
      return;
    }
    if (!target) {
      // reached the stand point: turn and climb on
      this.speed = 0;
      if (this.seat) {
        this.from.set(this.x, this.y, this.z);
        this.fromYaw = this.yaw;
        this.t = 0;
        this.state = "climb";
      } else {
        this.state = "idle";
        const done = this.arrive;
        this.arrive = null;
        done?.();
      }
      return;
    }
    const dx = target.x - this.x;
    const dz = target.y - this.z;
    const d = Math.hypot(dx, dz);
    this.speed += (WALK * this.pace - this.speed) * Math.min(1, dt * 6);
    const step = this.speed * dt;
    if (d <= step) {
      this.x = target.x;
      this.z = target.y;
      this.path.shift();
    } else {
      this.x += (dx / d) * step;
      this.z += (dz / d) * step;
      this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
    }
    this.phase += dt * (2.2 + this.speed * 1.55);
  }

  // painting: turned to the wall, the brush arm dabbing in little circles, the
  // palette held up in the other hand, and a palette bubble overhead
  private paintPose(time: number) {
    const g = this.figure;
    const k = (this.kit ??= paintKit());
    k.setColour(this.painting!);
    if (this.state === "idle") {
      this.yaw = lerpAngle(this.yaw, Math.atan2(MURAL.x - this.x, MURAL.z - this.z), 0.08);
      g.root.rotation.y = this.yaw;
    }
    const dab = time * 4.5 + this.seed;
    const r = g.arms[1];
    const l = g.arms[0];
    r.rotation.set(-2.0 + Math.sin(dab) * 0.28, Math.cos(dab) * 0.15, -0.35 + Math.cos(dab) * 0.22);
    l.rotation.set(-1.15, 0, 0.45);
    g.head.rotation.x = -0.12 + Math.sin(time * 1.1 + this.seed) * 0.05;
    g.head.rotation.y = Math.sin(dab) * 0.08;
    g.body.rotation.z = Math.sin(dab * 0.5) * 0.035;
    if (k.brush.parent !== r) {
      r.add(k.brush);
      k.brush.position.set(0, -0.2, 0.02);
    }
    if (k.palette.parent !== l) {
      l.add(k.palette);
      k.palette.position.set(0, -0.21, 0.04);
      k.palette.rotation.set(1.15, 0, -0.45);
    }
    if (k.emote.parent !== g.root) g.root.add(k.emote);
    k.emote.position.set(0, 1.45 + Math.sin(time * 2.4 + this.seed) * 0.03, 0);
    // a fleck of paint off the tip now and then
    k.brush.updateWorldMatrix(true, false);
    tipAt.set(0, -0.2, 0);
    k.brush.localToWorld(tipAt);
    g.root.worldToLocal(tipAt);
    k.fleck(g.root, tipAt, time);
  }

  // seated idle: bursts of typing, a pause to rest, a look round the room, a sip
  private work(dt: number) {
    this.activityLeft -= dt;
    if (this.activityLeft > 0) return;
    const r = this.rand();
    if (this.activity !== "type") {
      this.activity = "type";
      this.activityLeft = 5 + this.rand() * 10;
    } else if (r < 0.45) {
      this.activity = "rest";
      this.activityLeft = 2 + this.rand() * 4;
    } else if (r < 0.8) {
      this.activity = "glance";
      this.glanceYaw = (this.rand() - 0.5) * 1.4;
      this.activityLeft = 1.5 + this.rand() * 2;
    } else {
      this.activity = "sip";
      this.activityLeft = 2.6;
    }
  }

  private pose(time: number) {
    const g = this.figure;
    g.root.position.set(this.x, this.y, this.z);
    g.root.rotation.y = this.yaw;
    const breathe = Math.sin(time * 2.1 + this.seed) * 0.008;
    const seated = this.state === "seated" || this.state === "climb";

    if (!seated) {
      // the /drive walk: the gumdrop rocks side to side and hops a little each step
      const amp = Math.min(1, this.speed / 2.1);
      const s = Math.sin(this.phase);
      g.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * amp + breathe;
      g.body.rotation.set(Math.min(0.12, this.speed * 0.022), 0, s * 0.12 * amp);
      g.arms[0].rotation.set(-s * 0.8 * amp, 0, 0.25);
      g.arms[1].rotation.set(s * 0.8 * amp, 0, -0.25);
      g.head.rotation.set(-g.body.rotation.x * 0.7, 0, -s * 0.06 * amp + Math.sin(time * 0.7 + this.seed) * 0.02);
      g.head.position.y = HEAD_Y;
    } else {
      g.body.position.y = breathe;
      g.body.rotation.z = 0;
      let lean = 0.1;
      let headX = 0.22;
      let headY = 0;
      let armL = -1.05;
      let armR = -1.05;
      let splay = 0.12;
      const a = this.activity;
      if (this.state === "climb") {
        armL = armR = -0.3;
        splay = 0.35;
        headX = 0;
      } else if (a === "type") {
        // small alternating taps, in uneven bursts
        const burst = Math.max(0, Math.sin(time * 1.3 + this.seed));
        armL += Math.sin(time * 17 + this.seed) * 0.05 * burst;
        armR += Math.sin(time * 19 + this.seed + 1.7) * 0.05 * burst;
        headX += Math.sin(time * 0.4 + this.seed) * 0.03;
      } else if (a === "rest") {
        lean = 0.02;
        headX = 0.05;
        armL = armR = -0.75;
        splay = 0.2;
      } else if (a === "glance") {
        lean = 0.04;
        headX = 0;
        headY = this.glanceYaw;
        armL = armR = -0.85;
      } else if (a === "sip") {
        const k = Math.sin(Math.min(1, (2.6 - this.activityLeft) / 2.6) * Math.PI);
        armR = -1.0 - k * 1.25;
        headX = 0.12 - k * 0.25;
        lean = 0.06;
      }
      // ease toward the target pose so activity changes never snap
      const e = 0.12;
      g.body.rotation.x += (lean - g.body.rotation.x) * e;
      g.head.rotation.x += (headX - g.head.rotation.x) * e;
      g.head.rotation.y += (headY - g.head.rotation.y) * e * 0.6;
      g.head.rotation.z = Math.sin(time * 0.5 + this.seed) * 0.02;
      g.arms[0].rotation.x += (armL - g.arms[0].rotation.x) * (a === "type" ? 0.5 : e);
      g.arms[1].rotation.x += (armR - g.arms[1].rotation.x) * (a === "type" ? 0.5 : e);
      g.arms[0].rotation.z += (splay - g.arms[0].rotation.z) * e;
      g.arms[1].rotation.z += (-splay - g.arms[1].rotation.z) * e;
    }
    if (this.busy && this.state === "idle") {
      // making: both hands working low in front, head bent to it; wiping: one arm sweeping slowly
      const m = this.busy === 1;
      g.arms[0].rotation.set(-0.95 + Math.sin(time * 5.5) * (m ? 0.22 : 0.03), 0, 0.2);
      g.arms[1].rotation.set(-1.0 + Math.sin(time * (m ? 4.3 : 1.6) + 1.3) * (m ? 0.2 : 0.35), 0, m ? -0.2 : -0.3);
      g.head.rotation.x = m ? 0.28 : 0.1;
    }
    if (this.painting && (this.state === "idle" || this.state === "seated")) this.paintPose(time);
    else if (this.kit) this.kit.hide();
    if (this.look.held === "camcorder") this.holdCam();
    else this.cam?.removeFromParent();
    g.hair.position.y = g.head.position.y;
    g.hair.rotation.x = g.head.rotation.x + Math.sin(time * 1.3 + this.seed) * 0.02;
    g.hair.rotation.y = g.head.rotation.y;
    g.hair.rotation.z = g.head.rotation.z + Math.sin(time * 0.9 + 1) * 0.03;
  }

  // filming: the camcorder up at the chest in both hands, the strap hand on
  // the right, the left steadying it under the open screen, head bent to it
  private holdCam() {
    const g = this.figure;
    this.cam ??= camcorderModel();
    if (this.cam.parent !== g.body) {
      g.body.add(this.cam);
      this.cam.position.set(-0.01, 0.53, 0.3);
    }
    g.arms[1].rotation.set(-1.4, 0, 0.18);
    g.arms[0].rotation.set(-1.3, 0, -0.22);
    g.head.rotation.x = Math.max(g.head.rotation.x, 0.12);
  }

  private rand() {
    this.rng = (this.rng * 9301 + 49297) % 233280;
    return this.rng / 233280;
  }
}

function disposeFigure(f: Figure) {
  f.root.removeFromParent();
  f.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat()) {
      (m as THREE.MeshLambertMaterial).map?.dispose();
      m.dispose();
    }
  });
}

function lerpAngle(a: number, b: number, k: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * k;
}
