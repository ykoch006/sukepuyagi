// the café's music, for laptop apps (mixtapes): songs played lately, a way
// to put one in the queue, and the music app's youtube search (through the
// server, which holds the key). main.ts fills these in.

import type { Played, Video } from "../../net";

type Found = (q: string, items: Video[], error?: string) => void;

export const musicHub = {
  played: [] as Played[],
  queue: (_kind: "tape" | "yt", _id: string, _video?: { id: string; title: string; channel: string; len: number }) => {},
  // ask for a search; false when there's no café to ask. answers go to found
  find: (_q: string) => false as boolean,
  // the same for one video by its id (answered with q = the id)
  look: (_id: string) => false as boolean,
  found: new Set<Found>(),
};

// a youtube link (watch, youtu.be, shorts, embed, music) or a bare id → the id
export function youtubeId(text: string): string | null {
  const s = text.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u: URL;
  try {
    u = new URL(/^https?:/i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? u.pathname.slice(1, 12) : host === "youtube.com" ? u.searchParams.get("v") ?? /^\/(shorts|embed|live)\/([\w-]{11})/.exec(u.pathname)?.[2] ?? "" : "";
  return /^[\w-]{11}$/.test(id) ? id : null;
}
