// where windows sit on the laptop's desktop, and which is in front. kept as
// plain functions with no imports, so node can test them as they are.
//
// a window's place is kept as fractions of the desktop (0 to 1), so a layout
// still fits after the browser window changes size or you move to a phone.

export type Frac = { x: number; y: number; w: number; h: number };
export type Px = { x: number; y: number; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// fractions to pixels on a desktop this big, kept inside it: at least min
// wide and tall (or the whole desktop if that's smaller), with the title
// bar always reachable
export function toPx(f: Frac, desk: { w: number; h: number }, min: { w: number; h: number }): Px {
  const w = clamp(Math.round(f.w * desk.w), Math.min(min.w, desk.w), desk.w);
  const h = clamp(Math.round(f.h * desk.h), Math.min(min.h, desk.h), desk.h);
  const x = clamp(Math.round(f.x * desk.w), 0, desk.w - w);
  const y = clamp(Math.round(f.y * desk.h), 0, desk.h - h);
  return { x, y, w, h };
}

export function toFrac(p: Px, desk: { w: number; h: number }): Frac {
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return { x: r(p.x / desk.w), y: r(p.y / desk.h), w: r(p.w / desk.w), h: r(p.h / desk.h) };
}

// a fraction rect from storage, or null if it isn't one
export function validFrac(f: unknown): Frac | null {
  if (!f || typeof f !== "object") return null;
  const { x, y, w, h } = f as Record<string, unknown>;
  if (![x, y, w, h].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const n = (v: unknown) => clamp(v as number, 0, 1);
  if (n(w) < 0.05 || n(h) < 0.05) return null;
  return { x: n(x), y: n(y), w: n(w), h: n(h) };
}

// a fresh window: its default size, stepped down and right from the last
// one opened so they don't stack exactly on top of each other
export function cascade(size: { w: number; h: number }, n: number): Frac {
  const step = (n % 6) * 0.035;
  return { x: 0.06 + step, y: 0.05 + step, w: size.w, h: size.h };
}

// ── stacking: the order is back to front, the last one is in front ──
export function raise(order: string[], id: string): string[] {
  return [...order.filter((x) => x !== id), id];
}
export function drop(order: string[], id: string): string[] {
  return order.filter((x) => x !== id);
}
// the frontmost window that's showing (not minimised)
export function front(order: string[], minimised: (id: string) => boolean): string | null {
  for (let i = order.length - 1; i >= 0; i--) if (!minimised(order[i])) return order[i];
  return null;
}
// the window to bring forward next (alt+.): the one at the back, so
// pressing it again and again goes round them all
export function nextUp(order: string[], minimised: (id: string) => boolean): string | null {
  const showing = order.filter((id) => !minimised(id));
  return showing.length > 1 ? showing[0] : null;
}
