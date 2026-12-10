// friends and your status: what the server last said, and a way to ask it
// for changes. main.ts connects this to the socket; the regulars app listens.
// who sees what is decided on the server (friends only, ghost mode there too).

export type Avail = "around" | "busy" | "away" | "invisible";
export type Friend = { publicId: string; name: string; state: "friend" | "in" | "out" | "block"; online: boolean; avail: Avail | null; text: string; where: string | null };
export type Status = { avail: Avail; text: string };
type Ask = { a: "ask" | "remove" | "block" | "unblock"; peer?: number; publicId?: string };

const KEY = "sukepuyagi.status";
const load = (): Status => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (s && ["around", "busy", "away", "invisible"].includes(s.avail)) return { avail: s.avail, text: String(s.text ?? "").slice(0, 60) };
  } catch {}
  return { avail: "around", text: "" };
};

let list: Friend[] = [];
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
    known = true;
    problem = "";
    tell();
  },
  refused(why: string) {
    problem =
      why === "signin" ? "sign in to add friends." : why === "guest" ? "they're a guest: they need to sign in first." : why === "full" ? "your friends list is full." : "that didn't work.";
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
