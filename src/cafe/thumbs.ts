import * as THREE from "three";
import { buildFigure, HEAD_Y, type Appearance } from "./character";

// little portraits for the wardrobe: your look wearing one option, drawn by a
// small offscreen renderer and copied into each tile's own canvas. tiles are
// drawn a few per frame, and a newer request drops anything still queued.

export type Framing = "head" | "body";
const SIZE = 128;
let renderer: THREE.WebGLRenderer | null = null;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight("#fff4e6", "#8a8090", 2.6));
const sun = new THREE.DirectionalLight("#ffffff", 2.4);
sun.position.set(1, 2, 2.5);
scene.add(sun);
const cams: Record<Framing, THREE.PerspectiveCamera> = {
  head: new THREE.PerspectiveCamera(30, 1, 0.1, 10),
  body: new THREE.PerspectiveCamera(30, 1, 0.1, 10),
};
cams.head.position.set(0.3, HEAD_Y + 0.08, 1.55);
cams.head.lookAt(0, HEAD_Y - 0.02, 0);
cams.body.position.set(0.4, 0.7, 2.15);
cams.body.lookAt(0, 0.54, 0);

function draw(canvas: HTMLCanvasElement, look: Appearance, framing: Framing) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
  }
  const fig = buildFigure(look);
  fig.root.rotation.y = 0.3;
  scene.add(fig.root);
  renderer.render(scene, cams[framing]);
  scene.remove(fig.root);
  fig.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of ([] as THREE.Material[]).concat(m.material)) {
      (mat as THREE.MeshLambertMaterial).map?.dispose();
      mat.dispose();
    }
  });
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d")!;
  g.clearRect(0, 0, SIZE, SIZE);
  g.drawImage(renderer.domElement, 0, 0);
}

let queue: [HTMLCanvasElement, Appearance, Framing][] = [];
let running = false;
export function drawThumbs(jobs: [HTMLCanvasElement, Appearance, Framing][]) {
  queue = jobs;
  if (running) return;
  running = true;
  const step = () => {
    for (let i = 0; i < 3 && queue.length; i++) draw(...queue.shift()!);
    if (queue.length) requestAnimationFrame(step);
    else running = false;
  };
  requestAnimationFrame(step);
}
