import * as THREE from "three";
// streaks falling through a box outside the window, wrapping at the bottom.
// one LineSegments, positions rewritten each frame. where a streak lands, a
// short-lived splash: a couple of specks kicked up off the ground.
export function buildRain(box, count = 1800, ground = 0) {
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
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#8d9cba", transparent: true, opacity: 0.45, depthWrite: false }));
    lines.frustumCulled = false;
    const SPLASHES = 96;
    const LIFE = 0.14;
    const sPos = new Float32Array(SPLASHES * 2 * 3).fill(-50);
    const sAge = new Float32Array(SPLASHES).fill(LIFE);
    const sAt = new Float32Array(SPLASHES * 2);
    let next = 0;
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    const splashes = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: "#aab6cf", size: 2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }));
    splashes.frustumCulled = false;
    const object = new THREE.Group();
    object.add(lines, splashes);
    const update = (dt) => {
        const h = box.y1 - box.y0;
        for (let i = 0; i < count; i++) {
            const o = i * 6;
            const dy = speed[i] * dt;
            let y = pos[o + 1] - dy;
            let x = pos[o] - dy * WIND;
            if (y < box.y0) {
                // one in four landings leaves a visible splash
                if ((i & 3) === 0) {
                    sAge[next] = 0;
                    sAt[next * 2] = x;
                    sAt[next * 2 + 1] = pos[o + 2];
                    next = (next + 1) % SPLASHES;
                }
                y += h;
                x = THREE.MathUtils.lerp(box.x0, box.x1, Math.random());
            }
            pos[o] = x;
            pos[o + 1] = y;
            pos[o + 3] = x + WIND * LEN;
            pos[o + 4] = y + LEN;
        }
        geo.attributes.position.needsUpdate = true;
        for (let i = 0; i < SPLASHES; i++) {
            sAge[i] += dt;
            const o = i * 6;
            if (sAge[i] >= LIFE) {
                sPos[o + 1] = sPos[o + 4] = -50;
                continue;
            }
            const k = sAge[i] / LIFE;
            const up = ground + 0.07 * Math.sin(k * Math.PI);
            const x = sAt[i * 2];
            const z = sAt[i * 2 + 1];
            sPos.set([x - 0.05 * k, up, z, x + 0.05 * k, up * 0.9 + ground * 0.1, z], o);
        }
        sGeo.attributes.position.needsUpdate = true;
    };
    return { object, update };
}
