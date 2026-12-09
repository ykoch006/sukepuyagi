import * as THREE from "three";

// streaks falling through a box outside the window, wrapping at the bottom.
// one LineSegments, positions rewritten each frame.

export function buildRain(box: { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }, count = 1800) {
  const pos = new Float32Array(count * 6);
  const speed = new Float32Array(count);
  const LEN = 0.38;
  const WIND = 0.12;
  for (let i = 0; i < count; i++) {
    const x = THREE.MathUtils.lerp(box.x0, box.x1, Math.random());
    const y = THREE.MathUtils.lerp(box.y0, box.y1, Math.random());
    const z = THREE.MathUtils.lerp(box.z0, box.z1, Math.random());
    pos.set([x, y, z, x + WIND * LEN, y + LEN, z], i * 6);
    speed[i] = 8 + Math.random() * 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: "#8d9cba", transparent: true, opacity: 0.45, depthWrite: false }),
  );
  lines.frustumCulled = false;

  const update = (dt: number) => {
    const h = box.y1 - box.y0;
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const dy = speed[i] * dt;
      let y = pos[o + 1] - dy;
      let x = pos[o] - dy * WIND;
      if (y < box.y0) {
        y += h;
        x = THREE.MathUtils.lerp(box.x0, box.x1, Math.random());
      }
      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 3] = x + WIND * LEN;
      pos[o + 4] = y + LEN;
    }
    geo.attributes.position.needsUpdate = true;
  };

  return { object: lines, update };
}
