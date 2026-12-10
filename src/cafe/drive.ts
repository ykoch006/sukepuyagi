// the car park's cars (models from the drive game), and the handling for driving one: arcade-ish,
// a bicycle model with gentle grip. cars face +z (a yaw of 0), like people.

import * as THREE from "three";
import type { Model } from "./cars/truck";
import { SPECS, type Kind } from "./cars/vehicles";
import type { Rect } from "./room";

// the car park has one of each of the drive game's cars
export const CAR_KINDS: Kind[] = ["truck", "ae86", "evo", "miata", "turbo"];
export { SPECS };

// lights on while someone's driving it, brake lights when they brake
export function lightCar(m: Model, on: boolean, braking = false) {
  m.glows.forEach((g, i) => (g.material.opacity = on ? (i < 2 ? 0.95 : 0.75) : 0));
  m.brakeLights.emissive.set(on && braking ? "#e0332a" : "#3a0808");
}

// wheels turn with the steering and roll with the road
export function poseCar(m: Model, car: { steer: number; v: number }, dt: number, wheelR: number) {
  for (const s of m.steer) s.rotation.y = car.steer;
  for (const w of m.spin) w.rotation.x += (car.v / wheelR) * dt;
}

// one pair of headlight beams, moved onto whichever car you're driving
// (lights are costly in every shader, so parked cars don't get their own)
export function makeBeam() {
  const beam = new THREE.SpotLight("#fff1d0", 0, 18, 0.6, 0.5, 1.2);
  const fit = (lamp: THREE.Vector3) => {
    beam.position.copy(lamp);
    beam.target.position.set(lamp.x, 0, lamp.z + 6);
  };
  return { beam, fit };
}

export type Wheel = { throttle: number; steer: number; brake: boolean };

const ACCEL = 7;
const BRAKE = 14;
const MAX_FWD = 15;
const MAX_BACK = 5;
const DRAG = 0.6;
const ROLL = 1.2;
const WHEELBASE = 2.3;
const MAX_STEER = 0.55;

export class Car {
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  steer = 0;
  braking = false;
  constructor(x: number, z: number, yaw: number, readonly halfW: number, readonly halfL: number) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
  }

  // the four corners, for bumping into things
  corners(x = this.x, z = this.z, yaw = this.yaw) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const hl = this.halfL;
    const hw = this.halfW;
    return [
      [x + fx * hl + fz * hw, z + fz * hl - fx * hw],
      [x + fx * hl - fz * hw, z + fz * hl + fx * hw],
      [x - fx * hl + fz * hw, z - fz * hl - fx * hw],
      [x - fx * hl - fz * hw, z - fz * hl + fx * hw],
    ];
  }

  step(dt: number, w: Wheel, fits: (corners: number[][]) => boolean) {
    // pedals: forward to go, back to brake and then reverse
    const going = Math.sign(this.v);
    this.braking = w.brake || (w.throttle < 0 && going > 0) || (w.throttle > 0 && going < 0);
    if (w.brake) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), BRAKE * dt);
    else if (w.throttle > 0) this.v += (going < 0 ? BRAKE : ACCEL) * dt;
    else if (w.throttle < 0) this.v -= (going > 0 ? BRAKE : ACCEL * 0.6) * dt;
    else this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), ROLL * dt);
    this.v -= this.v * DRAG * 0.05 * dt;
    this.v = THREE.MathUtils.clamp(this.v, -MAX_BACK, MAX_FWD);
    // the wheel turns in gradually, and less at speed
    const want = w.steer * MAX_STEER * (1 - Math.min(0.55, Math.abs(this.v) / 30));
    this.steer += (want - this.steer) * Math.min(1, dt * 8);
    const yaw = this.yaw + ((this.v * Math.tan(this.steer)) / WHEELBASE) * dt;
    const x = this.x + Math.sin(yaw) * this.v * dt;
    const z = this.z + Math.cos(yaw) * this.v * dt;
    if (fits(this.corners(x, z, yaw))) {
      this.x = x;
      this.z = z;
      this.yaw = yaw;
    } else if (fits(this.corners(this.x, this.z, yaw))) {
      // nosed into something: turn on the spot is fine, but stop
      this.yaw = yaw;
      this.v *= -0.2;
    } else this.v *= -0.2;
  }
}

// a point is on the road if it's in any drivable rect and in no solid one
export function roadTest(drivable: Rect[], solid: () => Rect[]) {
  const inside = (r: Rect, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  return (corners: number[][]) => {
    const blocks = solid();
    for (const [x, z] of corners) {
      if (!drivable.some((r) => inside(r, x, z))) return false;
      if (blocks.some((r) => inside(r, x, z))) return false;
    }
    // the middle of each side too, so a thin pole can't slip between corners
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const mx = (corners[i][0] + corners[j][0]) / 2;
        const mz = (corners[i][1] + corners[j][1]) / 2;
        if (blocks.some((r) => inside(r, mx, mz))) return false;
      }
    return true;
  };
}
