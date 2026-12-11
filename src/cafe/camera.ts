import * as THREE from "three";

// orbit camera that stays inside the café's spaces: drag to swing round the
// focus, scroll to zoom. if the wanted spot is beyond a wall or the ceiling, it
// slides in along the line of sight instead. the spaces are boxes; the camera
// may travel as far as the roomiest box that holds the focus allows.

const MIN_DIST = 1.6;
const MAX_DIST = 9;

export type View = { yaw: number; pitch: number; dist: number; focus: THREE.Vector3 };

export function createCameraRig(camera: THREE.PerspectiveCamera, spaces: THREE.Box3[]) {
  const want: View = { yaw: Math.PI * 0.3, pitch: 0.5, dist: 8.5, focus: new THREE.Vector3(0, 0.9, 0) };
  const cur: View = { yaw: want.yaw, pitch: want.pitch, dist: want.dist, focus: want.focus.clone() };

  const dir = new THREE.Vector3();
  // how far along d from p before leaving this box
  const reach = (box: THREE.Box3, limit: number, p = cur.focus, d = dir) => {
    let t = limit;
    for (const axis of ["x", "y", "z"] as const) {
      const v = d[axis];
      if (Math.abs(v) < 1e-5) continue;
      const lim = v > 0 ? box.max[axis] : box.min[axis];
      const s = (lim - p[axis]) / v;
      if (s >= 0) t = Math.min(t, s);
    }
    return t;
  };
  const along = (yaw: number, pitch: number, out = new THREE.Vector3()) =>
    out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  // how far the camera could stand from focus in this direction, walls allowing
  const room = (focus: THREE.Vector3, yaw: number, pitch: number, limit = MAX_DIST) => {
    const d = along(yaw, pitch);
    let t = 0;
    for (const box of spaces) if (box.containsPoint(focus)) t = Math.max(t, reach(box, limit, focus, d));
    return t;
  };

  // first person: the camera at this eye, looking along yaw and pitch (null: orbit)
  let eye: THREE.Vector3 | null = null;
  const orbit = (dx: number, dy: number) => {
    want.yaw -= dx * 0.006;
    want.pitch = eye ? THREE.MathUtils.clamp(want.pitch + dy * 0.004, -1.1, 1.2) : THREE.MathUtils.clamp(want.pitch + dy * 0.004, 0.08, 1.25);
  };
  const firstPerson = (at: THREE.Vector3 | null) => {
    if (!!at === !!eye) {
      if (at) eye!.copy(at);
      return;
    }
    eye = at ? at.clone() : null;
    // looking out level; back in orbit, from above again
    want.pitch = at ? 0.05 : Math.max(0.3, want.pitch);
    if (at) cur.pitch = want.pitch;
  };
  const look = new THREE.Vector3();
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

    along(cur.yaw, cur.pitch, dir);
    if (eye) {
      // looking the other way along the same line the orbit camera would sit on
      camera.position.copy(eye);
      camera.lookAt(look.copy(eye).sub(dir));
      return;
    }
    let t = 0;
    for (const box of spaces) if (box.containsPoint(cur.focus)) t = Math.max(t, reach(box, cur.dist));
    if (t === 0) t = reach(spaces[0], cur.dist);
    camera.position.copy(cur.focus).addScaledVector(dir, Math.max(0.3, t));
    camera.lookAt(cur.focus);
  };

  return { orbit, zoom, frame, update, room, firstPerson, get view() { return want; }, get fp() { return !!eye; } };
}
