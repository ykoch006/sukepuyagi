// regulars' profiles: asked of the server one at a time and kept for a
// little while, so flicking between people doesn't ask again and again.
// main.ts connects this to the socket; the regulars app listens.

import type { Appearance } from "../../cafe/character";
import { cleanProfile, type Profile } from "../../../shared/profile";

export type Seen = Profile & {
  publicId: string;
  name: string;
  look: Appearance | null;
  title: string | null;
  // only when they show their time (always for your own)
  days: number | null;
  minutes: number | null;
  mine: boolean;
  guest: boolean;
};
// who: a public id, "peer:<connection id>" for someone here, or "me"
export type Who = string;

const FRESH_MS = 60_000;
const got = new Map<Who, { at: number; p: Seen | null }>();
const asked = new Map<Who, number>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
let problem = "";
// asked a couple a second at most, so a long friends list stays inside the
// server's allowance (it drops what's over)
const waiting: Who[] = [];
let pacing = 0;
const pace = () => {
  if (pacing) return;
  const next = () => {
    const who = waiting.shift();
    if (!who) return void (pacing = 0);
    asked.set(who, Date.now());
    if (who === "me") profiles.send({ t: "profile" });
    else if (who.startsWith("peer:")) profiles.send({ t: "profile", peer: Number(who.slice(5)) });
    else profiles.send({ t: "profile", publicId: who });
    pacing = window.setTimeout(next, 500);
  };
  next();
};

const lookOf = (l: any): Appearance | null => (l && typeof l.skin === "string" && typeof l.hair === "string" && typeof l.coat === "string" ? (l as Appearance) : null);

export const profiles = {
  send: (_m: Record<string, unknown>) => {},
  get problem() {
    return problem;
  },
  // what's known (undefined: not yet; null: nobody there, or hidden)
  get(who: Who): Seen | null | undefined {
    const hit = got.get(who);
    const stale = !hit || Date.now() - hit.at > FRESH_MS;
    if (stale && !waiting.includes(who) && Date.now() - (asked.get(who) ?? 0) > 5000) {
      // whoever's being looked at goes first
      waiting.unshift(who);
      pace();
    }
    return hit?.p;
  },
  save(p: Profile) {
    problem = "";
    profiles.send({ t: "profile", a: "set", ...cleanProfile(p) });
  },
  receive(m: any) {
    if (m.error) {
      problem = m.error === "signin" ? "sign in to keep a profile." : "that couldn't be saved.";
      return tell();
    }
    const keys: Who[] = [];
    if (typeof m.publicId === "string") keys.push(m.publicId);
    if (Number.isInteger(m.peer)) keys.push(`peer:${m.peer}`);
    if (m.mine) keys.push("me");
    const p: Seen | null = m.missing
      ? null
      : {
          ...cleanProfile(m),
          showTime: m.showTime === true,
          publicId: typeof m.publicId === "string" ? m.publicId : "",
          name: String(m.name ?? "someone").slice(0, 40),
          look: lookOf(m.look),
          title: typeof m.title === "string" ? m.title : null,
          days: Number.isFinite(m.days) ? m.days : null,
          minutes: Number.isFinite(m.minutes) ? m.minutes : null,
          mine: m.mine === true,
          guest: m.guest === true,
        };
    for (const k of keys) got.set(k, { at: Date.now(), p });
    tell();
  },
  on(f: () => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};
