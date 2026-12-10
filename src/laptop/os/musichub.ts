// the café's music, for laptop apps (mixtapes): songs played lately, and a
// way to put one in the queue. main.ts fills these in.

import type { Played } from "../../net";

export const musicHub = {
  played: [] as Played[],
  queue: (_kind: "tape" | "yt", _id: string, _video?: { id: string; title: string; channel: string; len: number }) => {},
};
