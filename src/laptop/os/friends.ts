// friends and your status: what the server last said, and a way to ask it
// for changes. main.ts connects this to the socket; the regulars app listens.
// who sees what is decided on the server (friends only, ghost mode there too).

export type Avail = "around" | "busy" | "away" | "invisible";
export type Friend = { publicId: string; name: string; state: "friend" | "in" | "out" | "block"; online: boolean; avail: Avail | null; text: string; where: string | null; home?: "friends" | "invited" | null; invited?: boolean };
export type Status = { avail: Avail; text: string };
type Ask = { a: "ask" | "remove" | "block" | "unblock" | "join" | "knock" | "welcome" | "decline" | "visit" | "invite" | "letin" | "turnaway"; peer?: number; publicId?: string };
export type Familiar = { publicId: string; name: string; minutes: number };
export type Knock = { publicId: string; name: string; table: string; at: number };

const KEY = "sukepuyagi.status";
const load = (): Status => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (s && ["around", "busy", "away", "invisible"].includes(s.avail)) return { avail: s.avail, text: String(s.text ?? "").slice(0, 60) };
  } catch {}
  return { avail: "around", text: "" };
};

let list: Friend[] = [];
let familiar: Familiar[] = [];
let knocks: Knock[] = [];
// friends at your door (the bell), newest last; they lapse after two minutes
let rings: { publicId: string; name: string; at: number }[] = [];
let status = load();
let known = false;
let problem = "";
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

export const friends = {
  sendAsk: (_m: Ask) => {},
  sendStatus: (_s: Status) => {},
  // people in the room now (connection ids), for "add a friend"
  here: (): { id: number; name: string }[] => [],
  signedIn: () => false,
  get list() {
    return list;
  },
  get familiar() {
    return familiar;
  },
  // friends asking to sit with you, newest last (they lapse after a few minutes)
  get knocks() {
    knocks = knocks.filter((k) => Date.now() - k.at < 5 * 60_000);
    return knocks;
  },
  get rings() {
    rings = rings.filter((k) => Date.now() - k.at < 2 * 60_000);
    return rings;
  },
  rang(publicId: string, name: string) {
    rings = [...rings.filter((x) => x.publicId !== publicId), { publicId, name, at: Date.now() }];
    tell();
  },
  letIn(publicId: string, yes: boolean) {
    rings = rings.filter((k) => k.publicId !== publicId);
    friends.sendAsk({ a: yes ? "letin" : "turnaway", publicId });
    tell();
  },
  knocked(k: Omit<Knock, "at">) {
    knocks = [...knocks.filter((x) => x.publicId !== k.publicId), { ...k, at: Date.now() }];
    tell();
  },
  answer(publicId: string, yes: boolean) {
    knocks = knocks.filter((k) => k.publicId !== publicId);
    friends.sendAsk({ a: yes ? "welcome" : "decline", publicId });
    tell();
  },
  said(text: string) {
    problem = text;
    tell();
  },
  get status() {
    return status;
  },
  get known() {
    return known;
  },
  get problem() {
    return problem;
  },
  receive(m: any) {
    list = Array.isArray(m?.friends) ? m.friends : [];
    familiar = Array.isArray(m?.familiar) ? m.familiar : [];
    known = true;
    problem = "";
    tell();
  },
  refused(why: string) {
    problem =
      why === "signin" ? "sign in to add friends." : why === "guest" ? "they're a guest: they need to sign in first." : why === "full" ? "your friends list is full."
        : why === "notseated" ? "they're not sitting at a table right now."
        : why === "tablefull" ? "their table's full."
        : why === "knocked" ? "you asked a moment ago: give them a minute."
        : why === "declined" || why === "notnow" ? "not right now, they said."
        : why === "nothome" ? "they're not home just now."
        : why === "doorclosed" ? "their door's closed."
        : why === "yourdoor" ? "your door's closed: open it in your room first."
        : why === "invitedonly" ? "they only have people over by invitation."
        : why === "rang" ? "you rang a moment ago: give them a minute."
        : why === "homefull" ? "their room's full."
        : why === "notfriend" ? "only friends can visit."
        : "that didn't work.";
    tell();
  },
  // connected again: the server forgets statuses, so say it once more
  connected() {
    known = false;
    friends.sendStatus(status);
  },
  setStatus(s: Status) {
    status = { avail: s.avail, text: s.text.slice(0, 60) };
    try {
      localStorage.setItem(KEY, JSON.stringify(status));
    } catch {}
    friends.sendStatus(status);
    tell();
  },
  ask(m: Ask) {
    problem = "";
    friends.sendAsk(m);
  },
  on(f: () => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};
