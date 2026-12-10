// the car park's cars: models and physics both come straight from the drive
// game. this file only describes the café's streets to that physics (a flat
// world, buildings as boxes) and poses the models the way the drive game does.

import * as THREE from "three";
import type { Model } from "./cars/truck";
import { SPECS, type Kind } from "./cars/vehicles";
import { Car, type Box, type Input, type World } from "./cars/physics";
import type { Rect } from "./room";
import type { Country } from "./country";

export { Car, SPECS, type Input };

// the car park has one of each of the drive game's cars
export const CAR_KINDS: Kind[] = ["truck", "ae86", "evo", "miata", "turbo"];
// the drive game's fixed physics step
export const STEP = 1 / 120;

const boxOf = (r: Rect): Box => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hw: (r.x1 - r.x0) / 2, hd: (r.z1 - r.z0) / 2, cos: 1, sin: 0 });

// the café's streets (and the country past them) as the drive game's world:
// flat in town, hilly out west; asphalt is "road" (pavements and the car park
// count as off it); anything solid is a box, roadside things are circles.
// solid() is asked every step, so parked cars can come and go.
export function streetWorld(roads: Rect[], solid: () => Rect[], walls: Rect[], country: Country): World {
  const fixed = [...walls, ...country.boxes].map(boxOf);
  const inside = (r: Rect, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  return {
    road: [{ x: 0, z: 0, tx: 0, tz: 1 }],
    height: country.height,
    edge: (x, z) => (roads.some((r) => inside(r, x, z)) || country.onRoad(x, z) ? 0 : 2),
    nearby: (x, z) => {
      const near = (b: Box) => Math.abs(b.x - x) < b.hw + 6 && Math.abs(b.z - z) < b.hd + 6;
      return {
        trees: country.trees.filter((t) => Math.abs(t.x - x) < 8 && Math.abs(t.z - z) < 8),
        boxes: [...fixed.filter(near), ...solid().map(boxOf).filter(near)],
      };
    },
    poles: [],
    bound: 400,
  };
}

// set the model from the car's state, as the drive game does each frame
export function poseCar(m: Model, c: Car) {
  m.root.position.set(c.x, c.y + 0.065, c.z);
  m.root.rotation.set(c.pitch, c.yaw, c.roll, "YXZ");
  m.body.rotation.set(c.bodyPitch, 0, c.bodyRoll);
  m.body.position.y = c.heave;
  for (const s of m.steer) s.rotation.y = -c.steer;
  m.spin.forEach((w, i) => (w.rotation.x = i < 2 ? c.frontSpin : c.rearSpin));
}

// lamps on while someone's driving it, brake lights when they brake
export function lightCar(m: Model, on: boolean, braking = false) {
  m.glows.forEach((g, i) => (g.material.opacity = on ? (i < 2 ? 0.95 : 0.75) : 0));
  m.brakeLights.emissive.set(on && braking ? "#e0332a" : "#3a0808");
}

// one headlight beam, moved onto whichever car you're driving
// (lights are costly in every shader, so parked cars don't get their own)
export function makeBeam() {
  const beam = new THREE.SpotLight("#fff1d0", 0, 18, 0.6, 0.5, 1.2);
  const fit = (lamp: THREE.Vector3) => {
    beam.position.copy(lamp);
    beam.target.position.set(lamp.x, 0, lamp.z + 6);
  };
  return { beam, fit };
}
