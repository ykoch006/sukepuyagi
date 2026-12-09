import * as THREE from "three";
import { ROOM } from "./room";

// orbit camera that stays inside the room: drag to swing round the focus,
// scroll to zoom. if the wanted spot is beyond a wall or the ceiling, it slides
// in along the line of sight instead.

const MIN_DIST = 1.6;
const MAX_DIST = 9;
const PAD = 0.15;

export type View = { yaw: number; pitch: number; dist: number; focus: THREE.Vector3 };

export function createCameraRig(camera: THREE.PerspectiveCamera) {
  const want: View = { yaw: Math.PI * 0.3, pitch: 0.5, dist: 8.5, focus: new THREE.Vector3(0, 0.9, 0) };
  const cur: View = { yaw: want.yaw, pitch: want.pitch, dist: want.dist, focus: want.focus.clone() };

  const lo = new THREE.Vector3(ROOM.x0 + PAD, 0.35, ROOM.z0 + PAD);
  const hi = new THREE.Vector3(ROOM.x1 - PAD, ROOM.h - 0.3, ROOM.z1 - PAD);
  const dir = new THREE.Vector3();

  const orbit = (dx: number, dy: number) => {
    want.yaw -= dx * 0.006;
    want.pitch = THREE.MathUtils.clamp(want.pitch + dy * 0.004, 0.08, 1.25);
  };
  const zoom = (delta: number) => {
    want.dist = THREE.MathUtils.clamp(want.dist * Math.exp(delta * 0.001), MIN_DIST, MAX_DIST);
  };
  const frame = (v: Partial<View>) => {
    if (v.yaw !== undefined) {
      // take the short way round
      const d = Math.atan2(Math.sin(v.yaw - want.yaw), Math.cos(v.yaw - want.yaw));
      want.yaw += d;
    }
    if (v.pitch !== undefined) want.pitch = v.pitch;
    if (v.dist !== undefined) want.dist = v.dist;
    if (v.focus) want.focus.copy(v.focus);
  };

  const update = (dt: number) => {
    const k = 1 - Math.exp(-dt * 6);
    cur.yaw += (want.yaw - cur.yaw) * k;
    cur.pitch += (want.pitch - cur.pitch) * k;
    cur.dist += (want.dist - cur.dist) * k;
    cur.focus.lerp(want.focus, 1 - Math.exp(-dt * 3));

    dir.set(Math.sin(cur.yaw) * Math.cos(cur.pitch), Math.sin(cur.pitch), Math.cos(cur.yaw) * Math.cos(cur.pitch));
    // the furthest we can go along dir before leaving the room box
    let t = cur.dist;
    for (const axis of ["x", "y", "z"] as const) {
      const d = dir[axis];
      if (Math.abs(d) < 1e-5) continue;
      const lim = d > 0 ? hi[axis] : lo[axis];
      const s = (lim - cur.focus[axis]) / d;
      if (s >= 0) t = Math.min(t, s);
    }
    camera.position.copy(cur.focus).addScaledVector(dir, Math.max(0.3, t));
    camera.lookAt(cur.focus);
  };

  return { orbit, zoom, frame, update, get view() { return want; } };
}
