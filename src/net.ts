import type { TableBoard } from "./tavli/board";
import type { MuralStroke } from "./mural/paint";

// pieces of a mural picture, each well under the server's message limit
const PICTURE_PIECE = 32_000;
import type { Appearance, SpecialId } from "./cafe/character";
import type { Wallet, You } from "./account";

// the line to the café server. it says hello with your look, then relays seat
// choices and look changes both ways. if the server can't be reached the café
// still works on its own; this keeps retrying quietly in the background.

// l: which floor (0 the main one, 1 the gallery); left out by anyone older
export type Spot = { x: number; z: number; yaw: number; l?: number };
// pos: where they're standing, if they're walking about rather than seated
export type Peer = { id: number; look: Appearance; name: string; seat: number | null; pos?: Spot | null; act?: string | null };
export type Scope = "room" | "table";
export type Line = { id: number; name: string; text: string; scope: Scope; at: number };
// a song in the café's queue: one of the café's own tapes, or a youtube video.
// `at` (server time) is set once it's playing
export type Song = { k: number; kind: "tape" | "yt"; id: string; title: string; channel: string; len: number; by: string; byId: number; at?: number };
// a youtube search result
export type Video = { id: string; title: string; channel: string; len: number };
// what's playing and what's next. `skew` is server time minus this clock
// skip: who's voted to skip what's playing, and how many votes it takes
export type MusicState = { now: Song | null; queue: Song[]; skew: number; skip?: { votes: number[]; need: number } };
// a pen stroke on a table's notebook: colour index, width, then x,y pairs on a 256 x 192 page
export type Stroke = { c: number; w: number; p: number[] };
// a sticky note on the pegboard; mine is the connection id of whoever put it up
export type Note = { id: number; by: string; mine: number; text: string; color: number; ink: Stroke[] | null; at: number };
// a song that played lately
export type Played = { kind: "tape" | "yt"; id: string; title: string; channel: string; len: number; by: string; at: number };
export type NetEvents = {
  // connected (again): everyone already here. anyone you knew before is replaced
  welcome: (id: number, peers: Peer[], history: Line[], music: MusicState) => void;
  music: (music: MusicState) => void;
  found: (q: string, items: Video[], error?: string) => void;
  pos: (id: number, at: Spot) => void;
  // the tavli board at your table
  tavli: (board: TableBoard) => void;
  // your friends list, and a friend request the server turned down
  friends: (m: unknown) => void;
  friendno: (why: string) => void;
  // a friend asks to sit with you; yours was passed on; a seat to take
  knock: (m: { publicId: string; name: string; table: string }) => void;
  knocked: (name: string) => void;
  // mail, the noticeboard, reports (laptop/os/social.ts reads them)
  social: (m: any) => void;
  // a regular's profile (laptop/os/profiles.ts reads it)
  profile: (m: any) => void;
  joinseat: (seat: number, table: string, by: string | null) => void;
  // voice at your table: who else has it on, and their connection setup
  voices: (ids: number[]) => void;
  // your apartment's layout (null: none kept yet; guest: kept on this browser instead)
  home: (m: { layout: unknown; guest?: boolean; saved?: boolean }) => void;
  // apartments: the door, the bell, invitations, a visit and who's in the room
  apt: (m: any) => void;
  // someone came back on a new connection: the figure moves to the new id
  renew: (from: number, to: number, look: Appearance, name: string) => void;
  rtc: (from: number, data: any) => void;
  join: (peer: Peer) => void;
  leave: (id: number) => void;
  look: (id: number, look: Appearance) => void;
  // someone (maybe you) now holds this seat, or none
  seat: (id: number, seat: number | null) => void;
  // the seat you asked for was taken first
  deny: (seat: number) => void;
  name: (id: number, name: string) => void;
  // someone said something (you included: that's the echo)
  said: (line: Line) => void;
  // you're talking too fast (or queueing too much); that wasn't sent
  hush: (about: "say" | "queue" | "notes") => void;
  // the pegboard's notes, all of them
  notes: (notes: Note[]) => void;
  // every table's notebook page (on arrival), a new stroke on one, or one wiped
  pages: (pages: Record<string, Stroke[]>) => void;
  ink: (table: string, stroke: Stroke) => void;
  page: (table: string, strokes: Stroke[]) => void;
  // songs played lately, newest first
  played: (list: Played[]) => void;
  // the mural wall: all of it (on arrival), a stroke (yours come back too),
  // someone's taken some of theirs back, or the oldest have gone
  mural: (strokes: MuralStroke[]) => void;
  paint: (stroke: MuralStroke) => void;
  unpaint: (by: number, g: number | null) => void;
  muraltrim: (n: number) => void;
  // someone started or stopped painting the mural (with this colour)
  act: (id: number, paint: string | null) => void;
  // who you are to the server: signed in (you), or a guest (null). can says
  // whether this server can sign people in. signin: a token or code that
  // didn't work ("forget" it, or the sign-in "expired")
  account: (you: You | null, can: boolean, signin: "forget" | "expired" | null) => void;
  wallet: (w: Wallet) => void;
  // the one carry-over of this browser's progress happened (or had already)
  claimed: (ok: boolean, plan: { owned: SpecialId[]; aura: number; days: number; minutes: number } | null) => void;
  // the server turned something down
  nope: (about: string, item: string, why: string) => void;
  // signed out or account deleted: you're a guest again, reconnecting
  signedOut: (why: "signedout" | "deleted") => void;
  // this account is in the café from another tab or device; this one waits
  elsewhere: () => void;
  banned: (until: number) => void;
  // the laptop's private things: replies to puts and pulls (os/vault.ts)
  vault: (m: any) => void;
  // lost the line: everyone else is gone until it comes back
  offline: () => void;
  full: () => void;
};

const toMusic = (m: any): MusicState => ({
  now: m?.now ?? null,
  queue: Array.isArray(m?.queue) ? m.queue : [],
  skew: typeof m?.clock === "number" ? m.clock - Date.now() : 0,
  skip: m?.skip && Array.isArray(m.skip.votes) ? { votes: m.skip.votes, need: Number(m.skip.need) || 1 } : undefined,
});

const RETRY_MIN = 1000;
const RETRY_MAX = 30000;
// until the first welcome the server may just be waking up (free hosting sleeps),
// so keep knocking at a steady pace instead of backing off
const WAKE_RETRY = 2000;

type Credentials = {
  // a saved session token, or a one-time code just back from discord
  get: () => { token?: string; code?: string };
  // the server handed over a new token (null: forget the old one)
  set: (token: string | null) => void;
};

export function createNet(url: string | null, getLook: () => Appearance, getName: () => string, on: NetEvents, creds: Credentials) {
  let ws: WebSocket | null = null;
  let me: number | null = null;
  let retry = RETRY_MIN;
  let timer = 0;
  let closed = false;
  // where you are: the café, or your apartment (said again on every hello)
  // kept for this tab, so a reload takes you back to your room or a friend's
  let saved = "";
  try {
    saved = sessionStorage.getItem("sukepuyagi.place") ?? "";
  } catch {}
  let place: "cafe" | "home" = saved === "home" || saved.startsWith("visit:") ? "home" : "cafe";
  // whose room you're visiting (their public id), so a reconnect walks back in
  let visit: string | null = saved.startsWith("visit:") ? saved.slice(6) : null;
  const keepPlace = () => {
    try {
      sessionStorage.setItem("sukepuyagi.place", visit ? `visit:${visit}` : place);
    } catch {}
  };
  // the seat you hold, resent after a reconnect so you keep it
  let wantSeat: number | null = null;
  // reached the server at least once this visit
  let met = false;
  // another tab has this account: don't fight it for the connection
  let parked = false;

  const send = (msg: object) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  const connect = () => {
    if (closed || !url) return;
    const sock = new WebSocket(url);
    ws = sock;
    sock.onopen = () => {
      retry = RETRY_MIN;
      // this tab's key for getting back into a game after a dropped connection
      let resume: string | null = null;
      try {
        resume = sessionStorage.getItem("sukepuyagi.resume");
      } catch {}
      send({ t: "hello", look: getLook(), name: getName(), ...creds.get(), resume, place, ...(visit ? { visit } : {}) });
    };
    sock.onmessage = (e) => {
      let m: any;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.t === "welcome") {
        me = m.id;
        met = true;
        try {
          if (typeof m.resume === "string") sessionStorage.setItem("sukepuyagi.resume", m.resume);
        } catch {}
        if (typeof m.token === "string") creds.set(m.token);
        else if (m.signin === "forget" || m.signin === "expired") creds.set(null);
        on.account(m.you && typeof m.you === "object" ? (m.you as You) : null, !!m.auth?.discord, m.signin === "forget" || m.signin === "expired" ? m.signin : null);
        on.welcome(m.id, m.peers, (m.history ?? []).map((h: any) => ({ ...h, scope: "room" })), toMusic(m.music));
        if (wantSeat !== null) send({ t: "seat", seat: wantSeat });
      } else if (m.t === "join") on.join({ id: m.id, look: m.look, name: m.name, seat: m.seat });
      else if (m.t === "name") on.name(m.id, m.name);
      else if (m.t === "said") on.said({ id: m.id, name: m.name, text: m.text, scope: m.scope, at: m.at });
      else if (m.t === "hush") on.hush(m.about === "queue" || m.about === "notes" ? m.about : "say");
      else if (m.t === "music") on.music(toMusic(m));
      else if (m.t === "tavli") on.tavli({ players: Array.isArray(m.players) ? m.players : [], game: m.game ?? null, note: String(m.note ?? "") });
      else if (m.t === "friends") on.friends(m);
      else if (m.t === "profile") on.profile(m);
      else if (m.t === "friendno") on.friendno(String(m.why ?? ""));
      else if (m.t === "knock" && typeof m.publicId === "string") on.knock({ publicId: m.publicId, name: String(m.name ?? "someone"), table: String(m.table ?? "") });
      else if (["mailbox", "mailno", "mailsent", "newmail", "notices", "reports", "reported"].includes(m.t)) on.social(m);
      else if (m.t === "knocked") on.knocked(String(m.name ?? ""));
      else if (m.t === "joinseat" && Number.isInteger(m.seat)) on.joinseat(m.seat, String(m.table ?? ""), typeof m.by === "string" ? m.by : null);
      else if (m.t === "notes") on.notes(Array.isArray(m.notes) ? m.notes : []);
      else if (m.t === "pages") on.pages(m.pages && typeof m.pages === "object" ? m.pages : {});
      else if (m.t === "ink" && typeof m.table === "string" && m.stroke) on.ink(m.table, m.stroke);
      else if (m.t === "page" && typeof m.table === "string") on.page(m.table, Array.isArray(m.strokes) ? m.strokes : []);
      else if (m.t === "played") on.played(Array.isArray(m.played) ? m.played : []);
      else if (m.t === "mural") on.mural(Array.isArray(m.strokes) ? m.strokes : []);
      else if (m.t === "paint" && m.stroke && Array.isArray(m.stroke.p)) on.paint(m.stroke);
      else if (m.t === "unpaint" && Number.isInteger(m.by)) on.unpaint(m.by, m.all ? null : Number(m.g));
      else if (m.t === "muraltrim" && Number.isInteger(m.n)) on.muraltrim(m.n);
      else if (m.t === "act" && Number.isInteger(m.id)) on.act(m.id, typeof m.paint === "string" ? m.paint : null);
      else if (m.t === "pos") on.pos(m.id, { x: m.x, z: m.z, yaw: m.yaw, l: m.l === 1 ? 1 : 0 });
      else if (m.t === "found") on.found(String(m.q ?? ""), Array.isArray(m.items) ? m.items : [], m.error);
      else if (m.t === "leave") on.leave(m.id);
      else if (["door", "doorbell", "invited", "visiting", "homefolk", "homepos", "visitend", "visitroom", "homeok"].includes(m.t)) {
        if (m.t === "visitend" && visit) {
          visit = null;
          place = "cafe";
          keepPlace();
        }
        on.apt(m);
      } else if (m.t === "home") on.home({ layout: m.layout ?? null, guest: !!m.guest, saved: !!m.saved });
      else if (m.t === "renew" && Number.isInteger(m.from) && Number.isInteger(m.to)) on.renew(m.from, m.to, m.look, String(m.name ?? ""));
      else if (m.t === "voices" && Array.isArray(m.ids)) on.voices(m.ids.filter(Number.isInteger));
      else if (m.t === "rtc" && Number.isInteger(m.from)) on.rtc(m.from, m.data);
      else if (m.t === "look") on.look(m.id, m.look);
      else if (m.t === "seat") on.seat(m.id, m.seat);
      else if (m.t === "deny") {
        if (wantSeat === m.seat) wantSeat = null;
        on.deny(m.seat);
      } else if (m.t === "full") on.full();
      else if (m.t === "wallet" && typeof m.balance === "number") on.wallet({ balance: m.balance, owned: Array.isArray(m.owned) ? m.owned : [], title: String(m.title ?? ""), minutes: Number(m.minutes) || 0, days: Number(m.days) || 0 });
      else if (m.t === "claimed") on.claimed(!!m.ok, m.plan ?? null);
      else if (m.t === "nope") on.nope(String(m.about ?? ""), String(m.item ?? ""), String(m.why ?? ""));
      else if (m.t === "signedout" || m.t === "deleted") {
        creds.set(null);
        on.signedOut(m.t);
      } else if (m.t === "items" || m.t === "putok" || m.t === "vaultno" || m.t === "forgot") on.vault(m);
      else if (m.t === "elsewhere") parked = true;
      else if (m.t === "banned") {
        closed = true;
        on.banned(Number(m.until) || 0);
      }
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      const was = me;
      me = null;
      if (was !== null) on.offline();
      if (closed) return;
      if (parked) return on.elsewhere();
      if (!met) {
        timer = window.setTimeout(connect, WAKE_RETRY);
        return;
      }
      // back off, with a little jitter so a restarted server isn't stampeded
      timer = window.setTimeout(connect, retry * (0.75 + Math.random() * 0.5));
      retry = Math.min(RETRY_MAX, retry * 2);
    };
  };
  // no server (a static-only build): stay on your own and never dial out
  if (url) {
    // a plain request wakes a sleeping host sooner than the socket alone
    fetch(url.replace(/^ws/, "http").replace(/\/ws$/, "/"), { mode: "no-cors", cache: "no-store" }).catch(() => {});
    connect();
  }

  return {
    get online() {
      return me !== null;
    },
    get id() {
      return me;
    },
    seat(seat: number | null) {
      wantSeat = seat;
      send({ t: "seat", seat });
    },
    say(text: string, scope: Scope) {
      send({ t: "say", text, scope });
    },
    name(name: string) {
      send({ t: "name", name });
    },
    look(look: Appearance) {
      send({ t: "look", look });
    },
    queue(kind: Song["kind"], id: string) {
      send({ t: "queue", kind, id });
    },
    pos(at: Spot) {
      send({ t: "pos", ...at });
    },
    tavli(msg: { a: string; from?: number; to?: number; die?: number }) {
      send({ t: "tavli", ...msg });
    },
    place(at: "cafe" | "home") {
      place = at;
      keepPlace();
      send({ t: "place", at });
    },
    // in someone's room (their public id), or not
    visiting(publicId: string | null) {
      visit = publicId;
      if (publicId) place = "home";
      keepPlace();
    },
    // at home in your own room when this tab last loaded
    get startsHome() {
      return place === "home" && !visit;
    },
    door(door: string | null) {
      send({ t: "door", ...(door ? { door } : {}) });
    },
    homePos(x: number, z: number, yaw: number, sit: boolean) {
      send({ t: "homepos", x, z, yaw, sit });
    },
    home(msg: { a: "get" } | { a: "save"; layout: unknown } | { a: "shelf"; shelf: unknown }) {
      send({ t: "home", ...msg });
    },
    // an invitation link: a free seat at that table, if there is one
    sitAt(table: string) {
      send({ t: "sitat", table });
    },
    voice(on: boolean) {
      send({ t: "voice", on });
    },
    rtc(to: number, data: object) {
      send({ t: "rtc", to, data });
    },
    friend(msg: { a: string; peer?: number; publicId?: string }) {
      send({ t: "friend", ...msg });
    },
    raw(m: Record<string, unknown>) {
      send(m);
    },
    status(s: { avail: string; text: string }) {
      send({ t: "status", ...s });
    },
    find(q: string) {
      send({ t: "find", q });
    },
    // one youtube video by id: answered as "found" with q set to the id
    video(id: string) {
      send({ t: "video", id });
    },
    // put a note up on the pegboard (pin: with your table's notebook drawing on it), or take yours down
    note(text: string, color: number, pin: boolean) {
      send({ t: "note", text, color, pin });
    },
    unnote(id: number) {
      send({ t: "unnote", id });
    },
    ink(stroke: Stroke) {
      send({ t: "ink", stroke });
    },
    wipe() {
      send({ t: "wipe" });
    },
    paint(stroke: Omit<MuralStroke, "by">) {
      send({ t: "paint", stroke });
    },
    // a picture laid on the mural: too big for one message, so it goes in pieces
    paintPicture(stroke: Omit<MuralStroke, "by"> & { img: string }) {
      const { img, ...rest } = stroke;
      const n = Math.ceil(img.length / PICTURE_PIECE);
      for (let i = 0; i < n; i++) send({ t: "paintimg", i, n, d: img.slice(i * PICTURE_PIECE, (i + 1) * PICTURE_PIECE), ...(i ? {} : { stroke: rest }) });
    },
    // painting the mural with this colour, or (null) not
    act(paint: string | null) {
      send({ t: "act", paint });
    },
    // take back one of your gestures, or (null) all of them
    unpaint(g: number | null) {
      send(g === null ? { t: "unpaint", all: true } : { t: "unpaint", g });
    },
    skip(k: number) {
      send({ t: "skip", k });
    },
    drop(k: number) {
      send({ t: "drop", k });
    },
    buy(item: SpecialId) {
      if (me === null) return false;
      send({ t: "buy", item });
      return true;
    },
    claim(local: { balance: number; owned: string[]; days: number; minutes: number }) {
      send({ t: "claim", local });
    },
    signOut(everywhere: boolean) {
      send({ t: "signout", everywhere });
    },
    deleteAccount() {
      send({ t: "deleteaccount", sure: true });
    },
    // the laptop's private things, for a signed-in account
    vault: {
      put: (q: number, items: object[]) => send({ t: "put", q, items }),
      pull: (q: number, since: number) => send({ t: "pull", q, since }),
      forget: () => send({ t: "forget", sure: true }),
    },
    // take the café back from the other tab
    resume() {
      if (!parked) return;
      parked = false;
      connect();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    },
  };
}

// same origin in production (the server serves the site); vite proxies /ws in dev
export function serverUrl(): string | null {
  const set = import.meta.env.VITE_SERVER_URL as string | undefined;
  // "none" builds a solo café for static hosting
  if (set === "none") return null;
  if (set) return set;
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}
