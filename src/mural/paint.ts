// the mural wall: how a stroke is drawn. everyone replays the same strokes in
// the same order, so every brush here has to come out the same each time: the
// ones with grain (spray, chalk) take their randomness from the stroke's seed.

export const MURAL_W = 1060;
export const MURAL_H = 590;
// bare plaster, the same as the café's walls, so the paint sits on the wall
export const WALL = "#e2d9c6";

export const BRUSHES = ["pen", "brush", "marker", "spray", "chalk", "nib", "eraser"] as const;
export type BrushName = (typeof BRUSHES)[number];

// b: brush index, c: colour, w: size, a: opacity in percent, s: seed,
// p: x,y pairs. by + g name the gesture it belongs to (for undo), k the chunk.
// img: a picture laid on the wall instead (a data url), p then its x, y, w, h.
export type MuralStroke = { by: number; g: number; k: number; b: number; c: string; w: number; a: number; s: number; p: number[]; img?: string };

// pictures decode in the background: a stroke whose picture isn't ready yet
// draws nothing, and the wall is painted again once it is
const pictures = new Map<string, HTMLImageElement>();
let pictureReady = () => {};
export function onPictureReady(fn: () => void) {
  pictureReady = fn;
}

function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// walk the line at an even spacing, calling at(x, y) along it
function along(p: number[], step: number, at: (x: number, y: number) => void) {
  if (p.length === 2) return at(p[0], p[1]);
  let carry = 0;
  for (let i = 2; i < p.length; i += 2) {
    const x0 = p[i - 2];
    const y0 = p[i - 1];
    const dx = p[i] - x0;
    const dy = p[i + 1] - y0;
    const len = Math.hypot(dx, dy);
    let d = carry;
    while (d <= len) {
      const t = len ? d / len : 0;
      at(x0 + dx * t, y0 + dy * t);
      d += step;
    }
    carry = d - len;
  }
}

const path = (g: CanvasRenderingContext2D, p: number[]) => {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  if (p.length === 2) g.lineTo(p[0] + 0.01, p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
};

export function drawMuralStroke(g: CanvasRenderingContext2D, st: { b: number; c: string; w: number; a: number; s: number; p: number[]; img?: string }) {
  const { p, w } = st;
  if (st.img) {
    let pic = pictures.get(st.img);
    if (!pic) {
      pic = new Image();
      pic.onload = () => pictureReady();
      pic.src = st.img;
      pictures.set(st.img, pic);
    }
    if (pic.complete && pic.naturalWidth && p.length === 4) g.drawImage(pic, p[0], p[1], p[2], p[3]);
    return;
  }
  if (p.length < 2) return;
  const alpha = st.a / 100;
  const brush = BRUSHES[st.b] ?? "pen";
  g.save();
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = g.fillStyle = brush === "eraser" ? WALL : st.c;
  g.globalAlpha = alpha;
  const rand = rng(st.s);
  switch (brush) {
    case "pen":
    case "eraser":
      g.lineWidth = w;
      path(g, p);
      g.stroke();
      break;
    case "brush":
      // soft edges: a thinner line with a blur of its own colour round it
      g.lineWidth = Math.max(1, w * 0.55);
      g.shadowColor = st.c;
      g.shadowBlur = w * 0.45;
      path(g, p);
      g.stroke();
      break;
    case "marker":
      // flat, see-through, and darker where it crosses other paint
      g.globalCompositeOperation = "multiply";
      g.globalAlpha = alpha * 0.6;
      g.lineCap = "square";
      g.lineJoin = "bevel";
      g.lineWidth = w;
      path(g, p);
      g.stroke();
      break;
    case "spray": {
      const r = w / 2;
      const n = Math.max(3, Math.round(w / 2.5));
      along(p, Math.max(1, w / 5), (x, y) => {
        for (let i = 0; i < n; i++) {
          const a = rand() * Math.PI * 2;
          const d = Math.sqrt(rand()) * r;
          g.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.2, 1.2);
        }
      });
      break;
    }
    case "chalk": {
      // dense grainy dots, with gaps where the wall's tooth shows through
      const r = w / 2;
      const n = Math.max(2, Math.round(w * 0.9));
      along(p, Math.max(1, w / 6), (x, y) => {
        for (let i = 0; i < n; i++) {
          const dx = (rand() * 2 - 1) * r;
          const dy = (rand() * 2 - 1) * r;
          if (dx * dx + dy * dy > r * r || rand() < 0.35) continue;
          const s = 1 + rand() * 1.5;
          g.fillRect(x + dx, y + dy, s, s);
        }
      });
      break;
    }
    case "nib": {
      // a flat pen held at an angle: thick one way, thin the other
      const nx = Math.cos(-Math.PI / 4) * (w / 2);
      const ny = Math.sin(-Math.PI / 4) * (w / 2);
      g.beginPath();
      if (p.length === 2) {
        g.moveTo(p[0] - nx, p[1] - ny);
        g.lineTo(p[0] + nx, p[1] + ny);
        g.lineWidth = 1.5;
        g.stroke();
        break;
      }
      for (let i = 2; i < p.length; i += 2) {
        const x0 = p[i - 2];
        const y0 = p[i - 1];
        const x1 = p[i];
        const y1 = p[i + 1];
        // wind every quad the same way, so overlaps fill rather than cancel
        const k = (x1 - x0) * ny - (y1 - y0) * nx >= 0 ? 1 : -1;
        g.moveTo(x0 - nx * k, y0 - ny * k);
        g.lineTo(x0 + nx * k, y0 + ny * k);
        g.lineTo(x1 + nx * k, y1 + ny * k);
        g.lineTo(x1 - nx * k, y1 - ny * k);
        g.closePath();
      }
      g.fill("nonzero");
      g.lineWidth = 1;
      g.stroke();
      break;
    }
  }
  g.restore();
}

export function paintWall(g: CanvasRenderingContext2D, strokes: Iterable<MuralStroke>) {
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  g.fillStyle = WALL;
  g.fillRect(0, 0, MURAL_W, MURAL_H);
  g.restore();
  for (const st of strokes) drawMuralStroke(g, st);
}
