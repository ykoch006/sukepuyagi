// the desk pet. it gets a little hungry, a little bored and sleepy over
// time, and cheers right up when you come back. it can't die, it never
// stays unhappy, and nothing is lost for being away: after a long absence
// it's simply been asleep. plain functions, no imports.

export type Kind = "cat" | "blob" | "bird";
export type Pet = { name: string; kind: Kind; fed: number; play: number; rest: number; at: number; born: number };
export const KINDS: Kind[] = ["cat", "blob", "bird"];
// needs never fall below this: a pet that's been left is peckish, not unwell
export const FLOOR = 25;
const HOUR = 3_600_000;
// how fast each need goes down, per hour, while you're around
const DRIFT = { fed: 6, play: 8, rest: 4 };

const clamp = (n: number) => Math.max(FLOOR, Math.min(100, Math.round(n)));

export function hatch(name: string, kind: Kind, now = Date.now()): Pet {
  return { name: cleanName(name), kind, fed: 80, play: 80, rest: 90, at: now, born: now };
}

export const cleanName = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 20) : "") || "mochi";

export function cleanPet(raw: any): Pet | null {
  if (!raw || typeof raw !== "object" || !KINDS.includes(raw.kind)) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 60);
  const t = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : Date.now());
  return { name: cleanName(raw.name), kind: raw.kind, fed: clamp(n(raw.fed)), play: clamp(n(raw.play)), rest: clamp(n(raw.rest)), at: t(raw.at), born: t(raw.born) };
}

// time passing. away for more than a few hours, it slept the whole time:
// rest comes back full and the others only drift to the floor at worst
export function age(p: Pet, now = Date.now()): Pet {
  const h = Math.max(0, (now - p.at) / HOUR);
  if (h > 6) return { ...p, rest: 100, fed: clamp(Math.min(p.fed, 60)), play: clamp(Math.min(p.play, 60)), at: now };
  return { ...p, fed: clamp(p.fed - DRIFT.fed * h), play: clamp(p.play - DRIFT.play * h), rest: clamp(p.rest - DRIFT.rest * h), at: now };
}

export type Act = "feed" | "play" | "nap" | "pat";
export function act(p: Pet, what: Act, now = Date.now()): Pet {
  const q = age(p, now);
  switch (what) {
    case "feed":
      return { ...q, fed: clamp(q.fed + 35), rest: clamp(q.rest - 3) };
    case "play":
      return { ...q, play: clamp(q.play + 30), fed: clamp(q.fed - 5), rest: clamp(q.rest - 8) };
    case "nap":
      return { ...q, rest: clamp(q.rest + 45) };
    case "pat":
      return { ...q, play: clamp(q.play + 8) };
  }
}

// one word for how it's doing; the lowest need decides, and every one of
// them is fixed by a click or two
export function mood(p: Pet): "happy" | "content" | "peckish" | "bored" | "sleepy" {
  const low = Math.min(p.fed, p.play, p.rest);
  if (low >= 70) return "happy";
  if (low >= 45) return "content";
  if (p.fed === low) return "peckish";
  if (p.rest === low) return "sleepy";
  return "bored";
}
