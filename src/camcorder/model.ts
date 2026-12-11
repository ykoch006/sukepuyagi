import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// a late-90s 3ccd minidv handycam, after the sony trv900e: a squarish
// silver-grey body, the big lens with its black rectangular hood low on the
// front, a carry handle on top with the stereo mic jutting out over the lens,
// the eyepiece at the back, the flip-out lcd on the left and the grip strap on
// the right. built once, in centimetres, and cloned for everyone who holds one
// (the clones share geometry and materials, so nothing here is ever disposed).
//
// local axes: the lens looks down +z, +y is up, the lcd is on +x (the
// camera's left as you hold it), the strap on -x.

let template: THREE.Group | null = null;

function labels() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#94979d";
  g.fillRect(0, 0, 256, 128);
  // the brushed finish
  for (let y = 0; y < 128; y += 2) {
    g.fillStyle = `rgba(255,255,255,${0.03 + ((y * 37) % 11) / 200})`;
    g.fillRect(0, y, 256, 1);
  }
  g.fillStyle = "#26272b";
  g.font = "bold 30px Arial, sans-serif";
  g.fillText("3CCD", 18, 46);
  g.font = "13px Arial, sans-serif";
  g.fillText("DIGITAL VIDEO CAMERA RECORDER", 18, 70);
  g.font = "bold 18px Arial, sans-serif";
  g.fillText("DCR-TRV", 18, 104);
  // the minidv mark: a little cassette
  g.strokeStyle = "#26272b";
  g.lineWidth = 3;
  g.strokeRect(190, 84, 46, 26);
  g.beginPath();
  g.arc(203, 97, 5, 0, Math.PI * 2);
  g.arc(223, 97, 5, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function build() {
  const root = new THREE.Group();
  root.name = "camcorder";
  const silver = new THREE.MeshLambertMaterial({ color: "#8f9298" });
  const silverDark = new THREE.MeshLambertMaterial({ color: "#6c6f75" });
  const black = new THREE.MeshLambertMaterial({ color: "#1b1c1f" });
  const rubber = new THREE.MeshLambertMaterial({ color: "#0f0f11" });
  const glass = new THREE.MeshLambertMaterial({ color: "#10161f", emissive: "#1c2c4a", emissiveIntensity: 0.6 });
  const red = new THREE.MeshLambertMaterial({ color: "#c41e1e", emissive: "#5a0808" });
  const screen = new THREE.MeshLambertMaterial({ color: "#2a3a4a", emissive: "#4b6a8a", emissiveIntensity: 0.55 });
  const panel = new THREE.MeshLambertMaterial({ map: labels() });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w: number, h: number, d: number, r = 0.6) => new RoundedBoxGeometry(w, h, d, 2, r);
  const tube = (r: number, len: number, seg = 18) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);

  // the body: the main block, a taller back where the tape and battery go
  add(box(8.6, 9.6, 15, 1.1), silver, 0, 0, -1);
  add(box(8.2, 2.2, 6, 0.8), silverDark, 0, -4.4, -5.2);
  // the battery on the back
  add(box(6.6, 5.2, 2.2, 0.5), black, -0.6, -1.4, -9.4);

  // the lens: a silver ring, the barrel, then the deep rectangular hood
  add(tube(3.3, 3.2), silver, -0.4, -1.2, 7.8);
  add(tube(3.45, 0.6), silverDark, -0.4, -1.2, 9.3);
  add(tube(3.0, 2.6), black, -0.4, -1.2, 10.8);
  const hood = new THREE.Group();
  hood.position.set(-0.4, -1.2, 13.2);
  root.add(hood);
  // four walls, open at the front: you can see down into the glass
  add(box(7.6, 0.7, 3.4, 0.3), black, 0, 3.1, 0, hood);
  add(box(7.6, 0.7, 3.4, 0.3), black, 0, -3.1, 0, hood);
  add(box(0.7, 6.6, 3.4, 0.3), black, 3.5, 0, 0, hood);
  add(box(0.7, 6.6, 3.4, 0.3), black, -3.5, 0, 0, hood);
  add(new THREE.CircleGeometry(2.7, 24), glass, -0.4, -1.2, 12.15);
  // the zoom and focus rings' knurling
  for (let i = 0; i < 3; i++) add(tube(3.15, 0.25), rubber, -0.4, -1.2, 10 + i * 0.7);

  // the handle on top: a bar on two posts
  add(box(2.6, 1.6, 15.5, 0.7), black, 0.6, 7.2, -0.6);
  add(box(2.2, 2.6, 2.6, 0.5), black, 0.6, 5.4, 5.4);
  add(box(2.2, 2.6, 2.4, 0.5), black, 0.6, 5.4, -6.4);
  // accessory shoe
  add(box(1.8, 0.4, 2.4, 0.1), silverDark, 0.6, 8.1, 0.4);
  // the stereo mic, out front over the hood, with its mesh end
  add(tube(1.1, 6.2), silver, 0.6, 7.2, 9.6);
  add(tube(1.15, 1.1), silverDark, 0.6, 7.2, 13.1);
  // the tally lamp under the mic
  add(new THREE.SphereGeometry(0.35, 8, 6), red, 0.6, 5.6, 6.8);

  // the viewfinder: a tube off the back top, the rubber eyecup on the end
  add(box(3.2, 3.2, 4.2, 0.6), black, 2.4, 3.6, -9.8);
  add(tube(1.5, 1.8), rubber, 2.4, 3.6, -12.6);

  // the flip-out lcd on the left (+x): hinged at its front edge and swung open,
  // the screen facing back at whoever's filming
  const hinge = new THREE.Group();
  hinge.position.set(4.45, 0.4, 4.6);
  hinge.rotation.y = -1.75;
  root.add(hinge);
  const lid = add(new THREE.BoxGeometry(0.7, 6.6, 9.2), [black, panel, black, black, black, black], 0, 0, -4.6, hinge);
  // the printed face is +x of the box: the outside when closed
  lid.castShadow = true;
  add(new THREE.PlaneGeometry(5.8, 7.6).rotateY(-Math.PI / 2), screen, -0.36, 0, -4.6, hinge);
  // the recess it folds into
  add(box(0.3, 6.2, 8.6, 0.1), silverDark, 4.3, 0.4, 0.2);

  // the strap side (-x): the grip strap bowed out, buttons at the back
  add(box(1.2, 4.6, 10, 0.5), rubber, -5.2, 0.2, -0.6);
  add(box(0.8, 1.2, 3, 0.3), black, -4.7, 0.2, 4.6);
  add(box(0.8, 1.2, 3, 0.3), black, -4.7, 0.2, -5.8);
  // start/stop at the back, under the thumb, and the mode dial
  add(new THREE.CylinderGeometry(0.9, 0.9, 0.6, 14).rotateX(Math.PI / 2), red, -2.6, -1.6, -8.8);
  add(new THREE.CylinderGeometry(1.4, 1.4, 0.8, 16), silverDark, -2.2, 4.9, -6.6);
  // a few buttons along the back
  for (let i = 0; i < 3; i++) add(box(1, 0.5, 0.5, 0.15), black, 2.4 - i * 1.4, -4.2, -8.3);

  root.scale.setScalar(0.0135);
  return root;
}

// a fresh copy to hold
export function camcorderModel() {
  template ??= build();
  return template.clone();
}
