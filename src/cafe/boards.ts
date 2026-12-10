// painting the café's shared surfaces: notebook pages (pen strokes), the
// pegboard of sticky notes, and the shelf of records played lately.

import type { Note, Played, Stroke } from "../net";

export const PAGE_W = 256;
export const PAGE_H = 192;
// pen colours by index; the last is the eraser (paper)
export const INK = ["#1e1e24", "#c8402a", "#2a5aa8", "#2e7a44", "#d89a2a", "#f6f2e6"];
export const PAPER = "#f6f2e6";
export const NOTE_COLORS = ["#f4e27a", "#f4a8b8", "#a8d8f0", "#b8e0a0", "#f4c890"];

// faint ruled lines, like a real notebook
function paper(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(90,120,170,0.18)";
  for (let y = h / 8; y < h; y += h / 8) g.fillRect(0, Math.round(y), w, Math.max(1, Math.round(h / 192)));
  g.fillStyle = "rgba(200,80,80,0.25)";
  g.fillRect(Math.round(w * 0.08), 0, Math.max(1, Math.round(w / 256)), h);
}

export function drawStroke(g: CanvasRenderingContext2D, st: Stroke, scale: number) {
  const p = st.p;
  if (p.length < 2) return;
  g.strokeStyle = INK[st.c] ?? INK[0];
  g.fillStyle = g.strokeStyle;
  g.lineWidth = st.w * scale;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (p.length === 2) {
    g.beginPath();
    g.arc(p[0] * scale, p[1] * scale, (st.w * scale) / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  g.moveTo(p[0] * scale, p[1] * scale);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * scale, p[i + 1] * scale);
  g.stroke();
}

// a whole page, onto a canvas of any size
export function paintPage(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const g = canvas.getContext("2d")!;
  paper(g, canvas.width, canvas.height);
  const scale = canvas.width / PAGE_W;
  for (const st of strokes) drawStroke(g, st, scale);
}

// the pegboard: holes in brown board, notes pinned in a loose grid with a slight tilt
export function paintBoard(canvas: HTMLCanvasElement, notes: Note[]) {
  const g = canvas.getContext("2d")!;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = "#b08a5c";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#8a6a44";
  for (let y = 8; y < H; y += 14) for (let x = 8; x < W; x += 14) g.fillRect(x, y, 2, 2);
  if (!notes.length) {
    g.fillStyle = "rgba(40,30,20,0.55)";
    g.font = "bold 16px monospace";
    g.textAlign = "center";
    g.fillText("no notes yet.", W / 2, H / 2 - 10);
    g.fillText("leave one!", W / 2, H / 2 + 12);
    return;
  }
  // up to 10 across two rows (the newest), 10 more behind if there are lots
  const shown = notes.slice(-10);
  // landscape boards take five across, tall ones two
  const cols = W >= H ? 5 : 2;
  const rows = Math.ceil(10 / cols);
  const cw = W / cols;
  const ch = H / rows;
  shown.forEach((n, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const tilt = (((n.id * 37) % 11) - 5) * 0.012;
    const size = Math.min(cw, ch) - 14;
    g.save();
    g.translate(col * cw + cw / 2, row * ch + ch / 2);
    g.rotate(tilt);
    g.fillStyle = "rgba(0,0,0,0.25)";
    g.fillRect(-size / 2 + 2, -size / 2 + 3, size, size);
    g.fillStyle = NOTE_COLORS[n.color] ?? NOTE_COLORS[0];
    g.fillRect(-size / 2, -size / 2, size, size);
    // a drawing pinned with it fills the top of the note
    let textTop = -size / 2 + 6;
    if (n.ink?.length) {
      const dh = n.text ? size * 0.55 : size - 14;
      const dw = Math.min(size - 8, (dh * 4) / 3);
      g.save();
      g.translate(-dw / 2, -size / 2 + 4);
      g.beginPath();
      g.rect(0, 0, dw, dh);
      g.clip();
      const scale = dw / PAGE_W;
      for (const st of n.ink) drawStroke(g, st, scale);
      g.restore();
      textTop += dh + 2;
    }
    g.fillStyle = "#2a2622";
    g.font = "10px monospace";
    g.textAlign = "left";
    g.textBaseline = "top";
    // wrap the words to the note
    const words = n.text.split(" ");
    let line = "";
    let y = textTop;
    const maxW = size - 10;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > maxW && line) {
        g.fillText(line, -size / 2 + 5, y);
        y += 11;
        line = w;
      } else line = t;
      if (y > size / 2 - 22) break;
    }
    if (line && y <= size / 2 - 22) g.fillText(line, -size / 2 + 5, y);
    g.fillStyle = "rgba(42,38,34,0.6)";
    g.font = "8px monospace";
    g.fillText(`— ${n.by}`.slice(0, 18), -size / 2 + 5, size / 2 - 11);
    // a pin
    g.fillStyle = "#c8402a";
    g.beginPath();
    g.arc(0, -size / 2 + 2, 3, 0, Math.PI * 2);
    g.fill();
    g.restore();
  });
}

// the shelf: record sleeves face out, one colour per song, title on a strip below
export function paintShelf(canvas: HTMLCanvasElement, played: Played[]) {
  const g = canvas.getContext("2d")!;
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  const n = 8;
  const slot = W / n;
  played.slice(0, n).forEach((p, i) => {
    let hash = 0;
    for (const ch of p.title) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const hue = hash % 360;
    const x = i * slot + 4;
    const s = Math.min(slot - 8, H - 4);
    g.fillStyle = `hsl(${hue} 45% 38%)`;
    g.fillRect(x, H - s - 2, s, s);
    // a record peeking out of the sleeve
    g.fillStyle = "#141416";
    g.beginPath();
    g.arc(x + s * 0.72, H - s / 2 - 2, s * 0.38, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = `hsl(${(hue + 160) % 360} 55% 60%)`;
    g.beginPath();
    g.arc(x + s * 0.72, H - s / 2 - 2, s * 0.1, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = `hsl(${hue} 45% 38%)`;
    g.fillRect(x, H - s - 2, s * 0.62, s);
    g.fillStyle = "rgba(255,248,230,0.9)";
    g.font = "8px monospace";
    g.textBaseline = "top";
    const words = p.title.toLowerCase().split(" ");
    let line = "";
    let y = H - s + 2;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > s * 0.56 && line) {
        g.fillText(line, x + 3, y);
        y += 9;
        line = w;
        if (y > H - 12) break;
      } else line = t;
    }
    if (line && y <= H - 12) g.fillText(line, x + 3, y);
  });
}
