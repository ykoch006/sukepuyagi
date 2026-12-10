// what someone at the mural wall carries and shows: a brush in their right
// hand tipped with the colour they're using, a palette in the left, a little
// palette bubble over their head, and flecks of paint coming off the brush.

import * as THREE from "three";

let bubbleTex: THREE.CanvasTexture | null = null;
// a speech bubble with a pixel palette and brush in it
function bubble() {
  if (bubbleTex) return bubbleTex;
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const g = c.getContext("2d")!;
  const px = (x: number, y: number, w: number, h: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };
  // the bubble, with a tail
  px(3, 2, 26, 22, "#2a2622");
  px(4, 3, 24, 20, "#f6f0e2");
  px(12, 24, 6, 2, "#2a2622");
  px(13, 24, 4, 1, "#f6f0e2");
  px(13, 26, 3, 2, "#2a2622");
  px(14, 25, 2, 1, "#f6f0e2");
  // the palette
  px(7, 8, 15, 10, "#c9935a");
  px(6, 10, 1, 6, "#c9935a");
  px(22, 9, 1, 7, "#c9935a");
  px(8, 18, 12, 1, "#c9935a");
  px(16, 14, 3, 3, "#f6f0e2");
  px(8, 10, 3, 3, "#d8402a");
  px(12, 9, 3, 3, "#f0c03c");
  px(17, 10, 3, 3, "#3a8ab0");
  px(9, 14, 3, 3, "#4a9a4a");
  // a brush across it
  px(19, 4, 2, 2, "#2a2622");
  px(20, 6, 2, 2, "#8a5a32");
  px(21, 8, 2, 2, "#8a5a32");
  px(22, 10, 2, 2, "#8a5a32");
  bubbleTex = new THREE.CanvasTexture(c);
  bubbleTex.magFilter = THREE.NearestFilter;
  bubbleTex.minFilter = THREE.NearestFilter;
  bubbleTex.colorSpace = THREE.SRGBColorSpace;
  return bubbleTex;
}

export type PaintKit = ReturnType<typeof paintKit>;

export function paintKit() {
  const wood = new THREE.MeshLambertMaterial({ color: "#8a5a32" });
  const tipMat = new THREE.MeshLambertMaterial({ color: "#c8402a" });
  const brush = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.16, 6), wood);
  handle.position.y = -0.06;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 6), new THREE.MeshLambertMaterial({ color: "#b8b0a0" }));
  ferrule.position.y = -0.15;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 6).rotateX(Math.PI), tipMat);
  tip.position.y = -0.18;
  brush.add(handle, ferrule, tip);

  const palette = new THREE.Group();
  const board = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.008, 12), new THREE.MeshLambertMaterial({ color: "#c9935a" }));
  board.scale.set(1, 1, 0.75);
  palette.add(board);
  ["#d8402a", "#f0c03c", "#3a8ab0", "#4a9a4a"].forEach((col, i) => {
    const dab = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), new THREE.MeshLambertMaterial({ color: col }));
    const a = -0.6 + i * 0.75;
    dab.position.set(Math.cos(a) * 0.045, 0.006, Math.sin(a) * 0.035);
    dab.scale.y = 0.35;
    palette.add(dab);
  });
  // the one you're using, mixed in the middle
  const mixed = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), tipMat);
  mixed.position.set(-0.03, 0.006, 0.02);
  mixed.scale.y = 0.35;
  palette.add(mixed);

  const emote = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubble(), transparent: true, depthWrite: false }));
  emote.scale.setScalar(0.28);
  emote.renderOrder = 5;

  const flecks: { s: THREE.Sprite; born: number; vx: number; vz: number }[] = [];
  const fleckMat = new THREE.SpriteMaterial({ color: "#c8402a", transparent: true, depthWrite: false });
  let lastFleck = 0;

  for (const m of [handle, ferrule, tip, board]) m.castShadow = true;

  return {
    brush,
    palette,
    emote,
    setColour(c: string) {
      tipMat.color.set(c);
      fleckMat.color.set(c);
    },
    // little drops of paint thrown off the brush now and then
    fleck(root: THREE.Object3D, at: THREE.Vector3, now: number) {
      if (now - lastFleck > 0.35) {
        lastFleck = now;
        const s = new THREE.Sprite(fleckMat.clone());
        s.scale.setScalar(0.025 + Math.random() * 0.015);
        root.add(s);
        s.position.copy(at);
        flecks.push({ s, born: now, vx: (Math.random() - 0.5) * 0.15, vz: (Math.random() - 0.5) * 0.15 });
      }
      for (let i = flecks.length - 1; i >= 0; i--) {
        const f = flecks[i];
        const age = now - f.born;
        f.s.position.x += f.vx * 0.016;
        f.s.position.z += f.vz * 0.016;
        f.s.position.y += (0.25 - age * 0.6) * 0.016;
        f.s.material.opacity = Math.max(0, 1 - age / 0.9);
        if (age > 0.9) {
          f.s.removeFromParent();
          f.s.material.dispose();
          flecks.splice(i, 1);
        }
      }
    },
    hide() {
      brush.removeFromParent();
      palette.removeFromParent();
      emote.removeFromParent();
      for (const f of flecks) {
        f.s.removeFromParent();
        f.s.material.dispose();
      }
      flecks.length = 0;
    },
  };
}
