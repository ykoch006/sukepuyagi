// the picture the camcorder makes: the 3d view cropped to 4:3 and run through
// a cheap 2d "minidv" pass (grade, colour bleed, scanlines, noise, vignette,
// the odd tracking wobble, the burned-in date). it only ever reads the webgl
// canvas, so nothing on the page round it (chat, names, the laptop, video
// players) can end up in a picture. no audio is taken at all, so voice chat
// and music stay out of recordings too.

export const OUT_W = 640;
export const OUT_H = 480;
export const FPS = 25; // pal
export const MAX_SECONDS = 60;

export type Fx = {
  timestamp: boolean;
  grade: boolean;
  bleed: boolean;
  scanlines: boolean;
  noise: boolean;
  vignette: boolean;
  tracking: boolean;
  // 0..1, how much of all of it
  strength: number;
};
export const FX_DEFAULT: Fx = { timestamp: true, grade: true, bleed: true, scanlines: true, noise: true, vignette: true, tracking: false, strength: 0.6 };
export const FX_NAMES: [keyof Fx, string][] = [
  ["timestamp", "date stamp"],
  ["grade", "tape colour"],
  ["bleed", "colour bleed"],
  ["scanlines", "scanlines"],
  ["noise", "noise"],
  ["vignette", "vignette"],
  ["tracking", "tracking wobble"],
];
export function cleanFx(raw: unknown): Fx {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...FX_DEFAULT };
  for (const [k] of FX_NAMES) if (typeof r[k] === "boolean") (out[k] as boolean) = r[k] as boolean;
  if (typeof r.strength === "number" && r.strength >= 0 && r.strength <= 1) out.strength = r.strength;
  return out;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const two = (n: number) => String(n).padStart(2, "0");
// as the handycam burns it in: "11 DEC 2026" over "21:41:05"
export const stampLines = (d: Date) => [`${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, `${d.getHours()}:${two(d.getMinutes())}:${two(d.getSeconds())}`];
// h:mm:ss:ff at 25 frames a second
export const timecode = (seconds: number) => {
  const f = Math.floor(seconds * FPS);
  const s = Math.floor(f / FPS);
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f % FPS)}`;
};
// the middle 4:3 of a w×h picture
export function crop43(w: number, h: number) {
  if (w / h > 4 / 3) {
    const sw = Math.round((h * 4) / 3);
    return { sx: Math.round((w - sw) / 2), sy: 0, sw, sh: h };
  }
  const sh = Math.round((w * 3) / 4);
  return { sx: 0, sy: Math.round((h - sh) / 2), sw: w, sh };
}

const canvas = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });

export function createCompositor() {
  const out = canvas(OUT_W, OUT_H);
  const g = out.getContext("2d", { alpha: false })!;
  // made once: scanlines, a vignette, a few frames of noise
  const scan = canvas(OUT_W, OUT_H);
  {
    const s = scan.getContext("2d")!;
    s.fillStyle = "#000";
    for (let y = 0; y < OUT_H; y += 2) s.fillRect(0, y, OUT_W, 1);
  }
  const vig = canvas(OUT_W, OUT_H);
  {
    const v = vig.getContext("2d")!;
    const r = v.createRadialGradient(OUT_W / 2, OUT_H / 2, OUT_H * 0.35, OUT_W / 2, OUT_H / 2, OUT_W * 0.62);
    r.addColorStop(0, "rgba(0,0,0,0)");
    r.addColorStop(1, "rgba(0,0,0,0.85)");
    v.fillStyle = r;
    v.fillRect(0, 0, OUT_W, OUT_H);
  }
  const noise = [0, 1, 2, 3].map(() => {
    const n = canvas(OUT_W / 2, OUT_H / 2);
    const c = n.getContext("2d")!;
    const img = c.createImageData(n.width, n.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    return n;
  });
  let wobbleUntil = 0;
  let nextWobble = performance.now() + 4000;

  // one frame from the 3d canvas
  const draw = (src: HTMLCanvasElement, fx: Fx, now = performance.now(), date = new Date()) => {
    if (!src.width || !src.height) return;
    const s = fx.strength;
    const { sx, sy, sw, sh } = crop43(src.width, src.height);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    // minidv's colour: a touch washed, warm, a bit of contrast in the mids
    g.filter = fx.grade && s > 0 ? `saturate(${1 - 0.22 * s}) contrast(${1 + 0.1 * s}) brightness(${1 + 0.04 * s}) sepia(${0.14 * s})` : "none";
    g.drawImage(src, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
    g.filter = "none";
    if (fx.bleed && s > 0) {
      // the colour smears sideways, a little to the right
      g.globalCompositeOperation = "screen";
      g.globalAlpha = 0.22 * s;
      g.drawImage(src, sx, sy, sw, sh, 3, 0, OUT_W, OUT_H);
      g.globalAlpha = 0.12 * s;
      g.drawImage(src, sx, sy, sw, sh, 6, 1, OUT_W, OUT_H);
      g.globalCompositeOperation = "source-over";
    }
    if (fx.tracking && s > 0) {
      if (now > nextWobble) {
        wobbleUntil = now + 250 + Math.random() * 350;
        nextWobble = now + 3500 + Math.random() * 7000;
      }
      if (now < wobbleUntil) {
        // a band near the bottom slips sideways, with a bright streak
        const y = OUT_H - 40 - Math.random() * 60;
        const h = 10 + Math.random() * 18;
        g.globalAlpha = 1;
        g.drawImage(out, 0, y, OUT_W, h, (Math.random() - 0.3) * 24 * s, y, OUT_W, h);
        g.fillStyle = `rgba(255,255,255,${0.25 * s})`;
        g.fillRect(0, y + Math.random() * h, OUT_W, 1 + Math.random() * 2);
      }
    }
    if (fx.noise && s > 0) {
      g.globalAlpha = 0.07 * s;
      g.globalCompositeOperation = "overlay";
      g.drawImage(noise[Math.floor(Math.random() * noise.length)], 0, 0, OUT_W, OUT_H);
      g.globalCompositeOperation = "source-over";
    }
    if (fx.scanlines && s > 0) {
      g.globalAlpha = 0.16 * s;
      g.drawImage(scan, 0, 0);
    }
    if (fx.vignette && s > 0) {
      g.globalAlpha = 0.55 * s;
      g.drawImage(vig, 0, 0);
    }
    g.globalAlpha = 1;
    if (fx.timestamp) {
      // white with a dark edge, bottom right, the way it burns onto tape
      const [day, time] = stampLines(date);
      g.font = "bold 22px 'Courier New', ui-monospace, monospace";
      g.textAlign = "right";
      g.lineJoin = "round";
      g.lineWidth = 4;
      g.strokeStyle = "rgba(0,0,0,0.75)";
      g.fillStyle = "#f4f4ee";
      for (const [i, line] of [day, time].entries()) {
        const y = OUT_H - 52 + i * 26;
        g.strokeText(line, OUT_W - 34, y);
        g.fillText(line, OUT_W - 34, y);
      }
      g.textAlign = "left";
    }
  };

  // a small copy for the album's thumbnails
  const thumb = () => {
    const t = canvas(160, 120);
    t.getContext("2d")!.drawImage(out, 0, 0, 160, 120);
    return toBlob(t, "image/jpeg", 0.8);
  };
  return { canvas: out, draw, thumb };
}
export type Compositor = ReturnType<typeof createCompositor>;

export const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("no picture"))), type, q));

// the best format this browser can record a canvas in
export function recordingType() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4;codecs=avc1", "video/mp4"]) if (MediaRecorder.isTypeSupported(t)) return t;
  return null;
}

// record the canvas (video only) until stop() or MAX_SECONDS. everything it
// holds (the stream's track, the recorder, the timer) is let go when it ends.
export function record(src: HTMLCanvasElement, done: (blob: Blob, mime: string, seconds: number) => void, failed: (why: string) => void) {
  const mime = recordingType();
  if (!mime || !src.captureStream) {
    failed("this browser can't record video.");
    return null;
  }
  const stream = src.captureStream(FPS);
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    failed("couldn't start recording.");
    return null;
  }
  const chunks: Blob[] = [];
  const started = performance.now();
  let ended = false;
  const cap = window.setTimeout(() => stop(), MAX_SECONDS * 1000);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    const seconds = Math.min(MAX_SECONDS, (performance.now() - started) / 1000);
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mime.split(";")[0] });
    chunks.length = 0;
    if (blob.size) done(blob, mime.split(";")[0], seconds);
    else failed("nothing was recorded.");
  };
  rec.onerror = () => stop();
  rec.start(1000);
  function stop() {
    if (ended) return;
    ended = true;
    clearTimeout(cap);
    if (rec.state !== "inactive") rec.stop();
    else stream.getTracks().forEach((t) => t.stop());
  }
  return {
    stop,
    get seconds() {
      return (performance.now() - started) / 1000;
    },
  };
}
