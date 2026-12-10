// a mixtape: a name, up to twenty tracks in order, and a cover. tracks are
// the café's own tapes or youtube videos the café has played, by id only:
// nothing is downloaded or copied. used by the laptop and by the server
// (which checks a gifted one before it goes in the mail). no imports.

export type Track = { kind: "tape" | "yt"; id: string; title: string; channel?: string; len?: number };
export type Cover = { color: string; ink: string; pattern: number; label: string };
export type Mixtape = { name: string; tracks: Track[]; cover: Cover };

export const MAX_TRACKS = 20;
export const PATTERNS = ["plain", "stripes", "dots", "checks", "waves", "stars"];
const HEX = /^#[0-9a-f]{6}$/i;
const YT = /^[\w-]{11}$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");

// tapes: the café's tape ids that exist
export function cleanMix(raw: any, tapes: Set<string>): Mixtape | null {
  if (!raw || typeof raw !== "object") return null;
  const tracks: Track[] = [];
  for (const t of Array.isArray(raw.tracks) ? raw.tracks.slice(0, MAX_TRACKS) : []) {
    if (t?.kind === "tape" && tapes.has(t.id)) tracks.push({ kind: "tape", id: t.id, title: text(t.title, 80) || t.id });
    else if (t?.kind === "yt" && typeof t.id === "string" && YT.test(t.id)) tracks.push({ kind: "yt", id: t.id, title: text(t.title, 120) || "a song", channel: text(t.channel, 60), len: Number.isInteger(t.len) && t.len > 0 && t.len < 36000 ? t.len : 0 });
  }
  const c = raw.cover ?? {};
  return {
    name: text(raw.name, 40) || "untitled mix",
    tracks,
    cover: {
      color: HEX.test(c.color) ? c.color.toLowerCase() : "#c98f8f",
      ink: HEX.test(c.ink) ? c.ink.toLowerCase() : "#1a1a22",
      pattern: Number.isInteger(c.pattern) && c.pattern >= 0 && c.pattern < PATTERNS.length ? c.pattern : 0,
      label: text(c.label, 24),
    },
  };
}

// move a track up or down (or nowhere, at the ends)
export function moveTrack(m: Mixtape, i: number, by: -1 | 1): Mixtape {
  const j = i + by;
  if (i < 0 || j < 0 || i >= m.tracks.length || j >= m.tracks.length) return m;
  const tracks = [...m.tracks];
  [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
  return { ...m, tracks };
}
