// mail, postcards, the guestbook (the pegboard's notes) and the noticeboard:
// what the server last said, and ways to ask it for things. main.ts connects
// this to the socket. who may write to whom is decided on the server.

import type { Note } from "../../net";

export type Mail = {
  id: number;
  mine: boolean;
  kind: "letter" | "card" | "tape";
  body: string;
  // a postcard's design and stamp, or a gifted mixtape
  card: any;
  at: number;
  read: boolean;
  archived: boolean;
  from: { name: string; publicId: string };
  to: { name: string; publicId: string };
};
export type Notice = { id: number; title: string; body: string; eventAt: number | null; at: number };
export type Report = { id: number; kind: string; about: string | null; snapshot: any; at: number };

const WHY: Record<string, string> = {
  signin: "sign in to use mail.",
  empty: "write something first.",
  notfriend: "you can only write to friends.",
  off: "they've turned mail off.",
  slow: "that's a lot of mail today: try again tomorrow.",
  theirsfull: "their mailbox is full.",
  report: "that couldn't be reported.",
};

const state = { mail: [] as Mail[], off: false, notices: [] as Notice[], reports: [] as Report[], notes: [] as Note[], admin: false, said: "", known: false };
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

export const social = {
  send: (_m: Record<string, unknown>) => {},
  me: () => 0,
  get state() {
    return state;
  },
  unread: () => state.mail.filter((m) => !m.mine && !m.read).length,
  // from the socket
  mailbox(m: any) {
    state.mail = Array.isArray(m?.mail) ? m.mail : [];
    state.off = !!m?.off;
    state.known = true;
    tell();
  },
  notices(list: unknown) {
    state.notices = Array.isArray(list) ? list : [];
    tell();
  },
  reports(list: unknown) {
    state.reports = Array.isArray(list) ? list : [];
    tell();
  },
  notes(list: Note[]) {
    state.notes = list;
    tell();
  },
  setAdmin(on: boolean) {
    state.admin = on;
    tell();
  },
  say(text: string) {
    state.said = text;
    tell();
  },
  refused(why: string) {
    social.say(WHY[why] ?? "that didn't work.");
  },
  // asking
  mail: (m: Record<string, unknown>) => social.send({ t: "mail", ...m }),
  report: (kind: "note" | "mail", id: number) => social.send({ t: "report", kind, id }),
  admin: (m: Record<string, unknown>) => social.send({ t: "admin", ...m }),
  on(f: () => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};
