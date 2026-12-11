// what a regular says about themselves: a few lines, what they're usually
// doing here, interests and languages as short tags, and whether their time
// in the café shows. used by the laptop (regulars) and by the server, which
// checks it before keeping it. no imports.

export type Profile = { bio: string; activity: string; interests: string[]; languages: string[]; showTime: boolean };

export const BIO_MAX = 280;
export const ACTIVITY_MAX = 40;
export const TAG_MAX = 24;
export const INTERESTS_MAX = 8;
export const LANGUAGES_MAX = 5;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");

// tags from a list, or from "a, b, c": short, one line, no repeats
export function tags(v: unknown, most: number): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  const out: string[] = [];
  for (const t of raw) {
    const s = text(t, TAG_MAX).replace(/\s+/g, " ").toLowerCase();
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= most) break;
  }
  return out;
}

export function cleanProfile(raw: any): Profile {
  return {
    bio: text(raw?.bio, BIO_MAX),
    activity: text(raw?.activity, ACTIVITY_MAX).replace(/\s+/g, " "),
    interests: tags(raw?.interests, INTERESTS_MAX),
    languages: tags(raw?.languages, LANGUAGES_MAX),
    showTime: raw?.showTime === true,
  };
}
