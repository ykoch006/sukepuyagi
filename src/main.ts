import { createCamcorder } from "./camcorder/camcorder";
import { createCafe, type Status } from "./cafe/cafe";
import { Ambience, type Channel } from "./cafe/audio";
import { createEditor } from "./editor";
import { loadLook } from "./cafe/wardrobe";
import type { Appearance, SpecialId } from "./cafe/character";
import { Aura, PRICES } from "./cafe/aura";
import { createTavli } from "./tavli/board";
import { friends } from "./laptop/os/friends";
import { social } from "./laptop/os/social";
import { musicHub } from "./laptop/os/musichub";
import { profiles } from "./laptop/os/profiles";
import { createVoice } from "./cafe/voice";
import { createPip, pipSupported } from "./pip";
import TABLES from "../shared/tables.json";
import { STARTER, SHELF_MAX, cleanLayout, cleanShelf, type Door, type Layout, type Shelf } from "../shared/furniture";
import { cleanMix, type Mixtape } from "../shared/mixtape";
import type { HomeLink, Folk, enterApartment } from "./places/apartment";
import { MENU, drinkName, type DrinkId } from "./cafe/drinks";
import { createNet, serverUrl, type MusicState, type Song, type Video } from "./net";
import { MusicPlayer, TRACKS, trackById } from "./music/tapes";
import { YouTubeScreen } from "./music/youtube";
import { loadKit, wallpaperTint } from "./laptop/kit";
import { PHASE_NAME, Pomodoro } from "./laptop/timer";
import { createLaptop } from "./laptop/laptop";
import { createVault } from "./laptop/os/vault";
import { startReminders } from "./laptop/os/reminders";
import { startStats } from "./laptop/os/stats";
import { frameRates, reduceMotion, settings } from "./laptop/os/settings";
import { createChat } from "./chat";
import { createNameTags } from "./nametags";
import { titleLabel, trackVisits } from "./regular";
import { createCorner } from "./corner";
import { createMural } from "./mural/editor";
import { loadName, saveName } from "./names";
import { carried, createAccountPane, loadToken, localProgress, markCarried, saveToken, takeSignIn } from "./account";
import { DEFAULT_LOOK, SPECIALS } from "./cafe/character";

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;

const canvas = $<HTMLCanvasElement>(".canvas");
const hint = $<HTMLElement>(".hint");
// phones and tablets: say tap and pinch instead of click and scroll
if (matchMedia("(pointer: coarse)").matches) hint.textContent = "tap a free seat to sit. drag to look around, pinch to zoom.";
const prompt = $<HTMLElement>(".prompt");
const where = $<HTMLElement>(".where");
const viewBtn = $<HTMLButtonElement>('[data-action="view"]');
const soundBtn = $<HTMLButtonElement>('[data-action="sound"]');
const mixer = $<HTMLElement>(".mixer");
const box = $<HTMLElement>(".box");
const masterBtn = $<HTMLButtonElement>('[data-action="master"]');

const sound = new Ambience();

// ── status line: where you are and how long you've been sitting ──
let status: Status | null = null;
let seatedAt = 0;
let mySeat: number | null = null;
// connection drops: in at least once; a pending "it's really gone"; whether we said so
let everIn = false;
let dropTimer = 0;
let saidLost = false;
// a link to a table (?table=…): that's where you'll sit once you're in
let inviteTo: string | null = (() => {
  const t = new URLSearchParams(location.search).get("table");
  return t && (TABLES as string[]).includes(t) ? t : null;
})();
const showWhere = () => {
  if (!status) return;
  if (status.phase === "arriving") where.textContent = "at the door";
  else if (status.phase === "walking") where.textContent = `heading to the ${status.seat}`;
  else if (status.phase === "about") where.textContent = "on your feet";
  else {
    const mins = Math.floor((performance.now() - seatedAt) / 60000);
    const time = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
    where.textContent = `${status.seat} · ${time}`;
  }
};
setInterval(showWhere, 15000);

// your laptop's look travels with yours, so the room sees its lid and sticker
const kit = loadKit();
// and so does whatever you're drinking
let drink: DrinkId | null = null;
// and the camcorder, while it's in your hands
let holding = false;
// how often you've been: your title, earned in this browser
const visits = trackVisits((_id, label) => {
  // signed in, the server keeps your title and says when it changes
  if (aura.server) return;
  chat.note(`you're a ${label} here now.`);
  cafe?.setLook(withKit(lookNow));
  net.look(withKit(lookNow));
});
const withKit = (look: Appearance): Appearance => ({ ...look, laptop: kit.lid, sticker: kit.sticker, drink: drink ?? undefined, held: holding ? "camcorder" : undefined, title: visits.title });
const laptopBtn = $<HTMLButtonElement>('[data-action="laptop"]');
const voiceBtn = $<HTMLButtonElement>('[data-action="voice"]');
const muteBtn = $<HTMLButtonElement>('[data-action="mute"]');
const inviteBtn = $<HTMLButtonElement>('[data-action="invite"]');
// set once voice exists: leaving your seat ends it
let leaveVoice = () => {};
// set once the laptop exists
let openLaptop = (_on: boolean) => {};

// where you are: the café, or a room (yours or a friend's), and that room while you're in it
let place: "cafe" | "home" = "cafe";
type Room = Awaited<ReturnType<typeof enterApartment>>;
let here: Room | null = null;
// set once the chat exists; the café reports its first status while it's being built
let afterStatus = () => {};
let cafe: ReturnType<typeof createCafe> | null = null;
try {
  cafe = createCafe(
    canvas,
    (s) => {
      if (s.phase === "seated" && status?.phase !== "seated") {
        seatedAt = performance.now();
        hint.dataset.hidden = "true";
      }
      status = s;
      afterStatus();
      viewBtn.textContent = s.view === "seat" ? "switch to room view" : "switch to seat view";
      viewBtn.hidden = s.phase !== "seated";
      laptopBtn.hidden = s.phase !== "seated";
      voiceBtn.hidden = inviteBtn.hidden = s.phase !== "seated";
      if (s.phase !== "seated") leaveVoice();
      if (s.phase !== "seated") openLaptop(false);
      showWhere();
    },
    (text) => {
      prompt.hidden = !text;
      prompt.textContent = text ?? "";
    },
    (seconds, dir) => sound.passBy(seconds, dir),
    (r) => {
      box.hidden = !r;
      if (!r) return;
      box.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
      box.style.width = `${Math.round(r.width)}px`;
      box.style.height = `${Math.round(r.height)}px`;
    },
    () => openLaptop(true),
    (x, z, yaw, l) => net.pos({ x, z, yaw, l }),
    () => net.seat(null),
  );
  cafe.setLook(withKit(loadLook()));
  cafe.onPet = () => chat.note(["yuumi purrs.", "yuumi leans into it.", "yuumi blinks slowly at you.", "yuumi headbutts your hand."][Math.floor(Math.random() * 4)]);
  cafe.setScreenTint(wallpaperTint(kit.wallpaper));
} catch {
  $<HTMLElement>(".failed").hidden = false;
}

if (import.meta.env.DEV) {
  Object.assign(window, { cafe });
  // the server groups seats into tables from shared/tables.json; it must match the room
  import("../shared/tables.json").then(({ default: tables }) => {
    const labels = cafe?.debug.room.seats.map((s) => s.label) ?? [];
    if (JSON.stringify(labels) !== JSON.stringify(tables)) console.warn("shared/tables.json is out of date with the room's seats:", labels);
  });
}

// ── your look ──
const youBtn = $<HTMLButtonElement>('[data-action="you"]');
const wardrobe = $<HTMLElement>(".wardrobe");
const narrow = matchMedia("(max-width: 560px)");
// aura builds up while you're seated, by real time, so a throttled background
// tab still counts. long gaps (a sleeping laptop) are capped.
const aura = new Aura();
let auraAt = performance.now();
setInterval(() => {
  const now = performance.now();
  const minutes = Math.min(2, (now - auraAt) / 60000);
  auraAt = now;
  if (status?.phase === "seated") aura.earn(minutes);
}, 5000);
if (import.meta.env.DEV) Object.assign(window, { aura });

// ── other people ──
// the server holds the room; until it answers (or if there isn't one) you're
// on your own in the café and can sit anywhere
const home = $<HTMLElement>(".home");
let lookNow = loadLook();
let nameNow = loadName();
// names of everyone here, for arrival lines
const names = new Map<number, string>();
const showCount = () => {
  const n = net.online ? (cafe?.peerCount ?? 0) : null;
  home.textContent = n === null ? "sukepuyagi" : n === 0 ? "sukepuyagi · just you" : `sukepuyagi · ${n + 1} here`;
};
const url = serverUrl();

// ── signing in ──
// back from discord with a one-time code, or a token kept from before
const signin = takeSignIn();
let signinCode = signin.code;
// the first answer after coming back from discord is a fresh sign-in
let signingIn = !!signinCode;
let titleNow = "";
// the laptop's private things: this browser's copy, and the account's on the server
const vault = createVault();
vault.resumeLast(!!loadToken());
const accountPane = createAccountPane({
  url,
  // what's still waiting to be kept on the server goes first
  signOut: (everywhere) => vault.whenSent(() => net.signOut(everywhere)),
  remove: () => net.deleteAccount(),
});
if (signin.error) accountPane.set({ note: signin.error === "denied" ? "you didn't sign in. nothing changed." : signin.error === "off" ? "signing in isn't set up on this café's server yet." : "discord didn't answer. try again in a bit." });
const elsewhereBtn = $<HTMLButtonElement>(".elsewhere");
elsewhereBtn.addEventListener("click", () => {
  elsewhereBtn.hidden = true;
  net.resume();
});

// ── opening the café ──
// free hosting puts the server to sleep when nobody's around. if it hasn't
// answered almost at once, a shop shutter covers the room until it does, then
// rolls up. the café works on its own behind it, so you can always go in anyway.
const shutter = $<HTMLElement>(".shutter");
let opened = !url;
const openShutter = () => {
  if (opened) return;
  opened = true;
  clearTimeout(shutterAt);
  if (shutter.hidden) return;
  shutter.dataset.up = "true";
  // after the roll-up (1.3s in the css); a timer, since background tabs skip transition events
  window.setTimeout(() => (shutter.hidden = true), 1400);
};
const shutterAt = window.setTimeout(() => {
  if (opened) return;
  shutter.hidden = false;
  window.setTimeout(() => ($<HTMLElement>(".shutterNote").hidden = opened), 4000);
  window.setTimeout(() => ($<HTMLElement>(".shutterSkip").hidden = opened), 12000);
}, 700);
$<HTMLButtonElement>(".shutterSkip").addEventListener("click", openShutter);
// solo build: no one to talk to, so no chat button
if (!url) $<HTMLButtonElement>('[data-action="chat"]').hidden = true;
const net = createNet(url, () => withKit(lookNow), () => nameNow, {
  welcome: (_id, peers, history, m) => {
    clearTimeout(dropTimer);
    openShutter();
    friends.connected();
    setMusic(m, false);
    cafe?.setPeers(peers);
    for (const p of peers) if (p.act) cafe?.peerAct(p.id, p.act);
    // arrived by an invitation link: a seat at that table
    if (inviteTo && !cafe?.seated) net.sitAt(inviteTo);
    inviteTo = null;
    // back after a drop: still painting
    if (mural?.isOpen) net.act(mural.colour);
    cafe?.setAsk((seat) => net.seat(seat));
    // keep the seat you took while on your own, if nobody else has it
    const mine = cafe?.yourSeat ?? null;
    if (mine !== null) net.seat(mine);
    names.clear();
    for (const p of peers) names.set(p.id, p.name);
    // a blip: the chat you had is still right. a longer drop: catch up
    if (!everIn || saidLost) {
      chat.clear();
      for (const line of history) chat.add(line, false, false);
    }
    if (!everIn) chat.note(peers.length ? `you're in. ${peers.length === 1 ? "one other person is" : `${peers.length} others are`} here.` : "you're in. nobody else is here yet.");
    else if (saidLost) chat.note("back in.");
    everIn = true;
    saidLost = false;
    chat.refresh();
    showCount();
  },
  join: (p) => {
    cafe?.addPeer(p.id, p.look);
    names.set(p.id, p.name);
    if (place === "cafe") chat.note(`${p.name} came in`);
    showCount();
  },
  leave: (id) => {
    cafe?.removePeer(id);
    chat.dropBubble(id);
    const name = names.get(id);
    names.delete(id);
    if (name && place === "cafe") chat.note(`${name} left`);
    showCount();
  },
  look: (id, look) => cafe?.peerLook(id, look),
  name: (id, name) => {
    if (id === net.id) return;
    const was = names.get(id);
    names.set(id, name);
    if (was) chat.note(`${was} is now ${name}`);
  },
  voices: (ids) => voice.voices(ids),
  rtc: (from, data) => void voice.rtc(from, data),
  seat: (id, seat) => {
    if (id === net.id) {
      mySeat = seat;
      // a new table: the server sends its board, if there's a game on
      board.clearTable();
      if (seat !== null) cafe?.confirmSeat(seat);
      corner.moved();
    } else cafe?.peerSeat(id, seat);
  },
  said: (line) => chat.add(line, line.id === net.id),
  hush: (about) => (about === "notes" ? corner.hush() : chat.note(about === "queue" ? "two of your songs are already waiting" : "slow down a little")),
  notes: (list) => {
    corner.setNotes(list);
    social.notes(list);
  },
  social: (m) => {
    if (m.t === "mailbox") social.mailbox(m);
    else if (m.t === "notices") social.notices(m.notices);
    else if (m.t === "reports") social.reports(m.reports);
    else if (m.t === "mailno") social.refused(String(m.why ?? ""));
    else if (m.t === "mailsent") social.say("sent.");
    else if (m.t === "reported") social.say("reported. an admin will look at it.");
    else if (m.t === "newmail") {
      const line = `${m.kind === "card" ? "a postcard" : "a letter"} from ${m.from}. it's in mail on your laptop.`;
      chat.note(line);
      if (laptop.isOpen) laptop.notify(line);
    }
  },
  pages: (all) => corner.setPages(all),
  ink: (table, st) => corner.ink(table, st),
  page: (table, strokes) => corner.page(table, strokes),
  played: (list) => {
    corner.setPlayed(list);
    musicHub.played = list;
  },
  mural: (strokes) => mural.setAll(strokes),
  paint: (st) => mural.add(st),
  unpaint: (by, g) => mural.remove(by, g),
  muraltrim: (n) => mural.trim(n),
  act: (id, paint) => cafe?.peerAct(id, paint),
  music: (m) => setMusic(m, true),
  found: (q, items, error) => {
    showFound(q, items, error);
    for (const f of musicHub.found) f(q, items, error);
  },
  pos: (id, at) => cafe?.peerPos(id, at.x, at.z, at.yaw, at.l ?? 0),
  friends: (m) => friends.receive(m),
  profile: (m) => profiles.receive(m),
  friendno: (why) => friends.refused(why),
  knock: (k) => {
    friends.knocked(k);
    const line = `${k.name} would like to sit with you. answer in regulars on your laptop.`;
    chat.note(line);
    if (laptop.isOpen) laptop.notify(line);
  },
  knocked: (name) => friends.said(`asked ${name}. you'll sit down if they say yes.`),
  joinseat: (seat, table, by) => {
    if (seat < 0) return chat.note(`the ${table} is full just now.`);
    friends.said(by ? `${by} said yes: off to the ${table}.` : `off to the ${table}.`);
    net.seat(seat);
  },

  tavli: (b) => {
    board.setTable(b);
    // someone wants a game at your table: say so, once
    const asking = !b.game && b.players.find((p) => p && p.id !== net.id);
    if (asking && !(laptop.isOpen && laptop.app === "games")) chat.note(`${asking.name} wants to play tavli. open games on your laptop to join.`);
  },
  deny: () => {
    prompt.hidden = false;
    prompt.textContent = "someone just took that seat";
  },
  // a short drop changes nothing on screen: everyone stays where they are and
  // the music plays on. only if it lasts does the room empty out
  offline: () => {
    accountPane.set({ online: false });
    vault.offline();
    cafe?.setAsk(null);
    clearTimeout(dropTimer);
    dropTimer = window.setTimeout(() => {
      board.clearTable();
      setMusic({ now: null, queue: [], skew: 0 }, false);
      cafe?.clearPeers();
      names.clear();
      chat.note("lost the connection. trying again…");
      saidLost = true;
      chat.refresh();
      showCount();
    }, 6000);
  },
  apt: (m) => onApt(m),
  home: (m) => {
    const w = homeWait;
    homeWait = null;
    w?.(m.guest || !m.layout ? localHome() : cleanLayout(m.layout, homeLink.owned));
  },
  renew: (from, to, look, name) => {
    cafe?.renamePeer(from, to, look);
    chat.dropBubble(from);
    names.delete(from);
    names.set(to, name || "someone");
    showCount();
  },
  full: () => {
    openShutter();
    chat.note("the café is full right now. trying again in a bit…");
  },
  account: (you, can, why) => {
    social.setAdmin(!!(you as { admin?: boolean } | null)?.admin);
    accountPane.set({ you, can, online: true, ...(why === "expired" ? { note: "that sign-in didn't go through. try again." } : why === "forget" ? { note: "you were signed out." } : {}) });
    const fresh = signingIn;
    signingIn = false;
    vault.connect(you?.key ?? null, you ? net.vault : null);
    const moved = vault.takeMoved();
    if (moved) chat.note(`moved ${moved} thing${moved === 1 ? "" : "s"} from this browser's laptop into your account.`);
    if (!you) {
      aura.ask = null;
      aura.setServer(null);
      return;
    }
    aura.ask = (id) => net.buy(id);
    aura.setServer(you);
    titleNow = you.title;
    if (fresh && you.look) {
      // an account that already had a look and name: this browser takes them on
      lookNow = { ...DEFAULT_LOOK, ...(you.look as Partial<Appearance>) };
      editor.setLook(lookNow);
      cafe?.setLook(withKit(lookNow));
      net.look(withKit(lookNow));
    }
    if (fresh) chat.note("signed in. your look and aura are kept on the café's server now.");
    if (you.name && you.name !== nameNow) {
      nameNow = you.name;
      saveName(nameNow);
    }
    // a new account: offer this browser's progress, once (the server caps it)
    if (you.claimable) {
      net.claim(carried() ? { balance: 0, owned: [], days: 0, minutes: 0 } : localProgress());
      markCarried();
    } else editor.owned();
  },
  wallet: (w) => {
    aura.setServer(w);
    if (titleNow && w.title !== titleNow) {
      const label = titleLabel(w.title);
      if (label) chat.note(`you're a ${label} here now.`);
    }
    titleNow = w.title;
  },
  claimed: (ok, plan) => {
    if (ok && plan && (plan.aura || plan.owned.length)) {
      const things = plan.owned.map((id) => SPECIALS[id]?.name ?? id);
      chat.note(`brought over ${[plan.aura ? `${plan.aura} aura` : "", things.join(", ")].filter(Boolean).join(" and ")} from this browser.`);
    }
    editor.owned();
  },
  nope: (about, item, why) => {
    if (about !== "buy") return;
    aura.refused(item);
    chat.note(why === "short" ? "not enough aura for that yet" : why === "owned" ? "that's already yours" : "the café couldn't sell you that just now");
  },
  vault: (m) => vault.handle(m),
  signedOut: (why) => {
    vault.signedOut();
    aura.ask = null;
    aura.setServer(null);
    editor.owned();
    const note = why === "deleted" ? "your account is gone. this browser keeps its own look, and you're a guest again." : "signed out. you're a guest in this browser again.";
    accountPane.set({ you: null, note });
    chat.note(note);
  },
  elsewhere: () => {
    chat.note("you're in the café in another tab, so this one has stepped out.");
    elsewhereBtn.hidden = false;
  },
  banned: () => chat.note("this account can't come into the café right now."),
}, {
  get: () => (signinCode ? { code: signinCode } : ((t) => (t ? { token: t } : {}))(loadToken())),
  set: (token) => {
    signinCode = null;
    saveToken(token);
  },
});

// ── the pegboard, the table notebooks and the record shelf ──
const corner = createCorner({
  net,
  surfaces: () => cafe?.surfaces() ?? null,
  nearBoard: () => !!cafe?.nearBoard,
  table: () => cafe?.table ?? null,
  replay: (p) => queueSong(p.kind, p.id, { id: p.id, title: p.title, channel: p.channel, len: p.len }),
  myName: () => nameNow,
  note: (t) => chat.note(t),
});
corner.ready();
// the mural wall in the tatami room
const mural = createMural({
  net,
  surface: () => cafe?.surfaces().mural ?? null,
  near: () => !!cafe?.nearMural,
  note: (t) => chat.note(t),
  // you at the wall, brush in hand: shown on you here, and to everyone (at
  // most about once a second as the colour changes)
  painting: (c) => {
    cafe?.setPainting(c);
    paintWant = c;
    if (!paintTimer) {
      net.act(c);
      paintSent = c;
      paintTimer = window.setTimeout(function again() {
        paintTimer = 0;
        if (paintWant !== paintSent) {
          net.act(paintWant);
          paintSent = paintWant;
          paintTimer = window.setTimeout(again, 900);
        }
      }, 900);
    }
  },
});
let paintWant: string | null = null;
let paintSent: string | null = null;
let paintTimer = 0;
if (cafe) cafe.onBoard = (w) => (w === "mural" ? mural.open() : corner.show(w));
const chat = createChat({
  panel: $<HTMLElement>(".chat"),
  button: $<HTMLButtonElement>('[data-action="chat"]'),
  bubbles: $<HTMLElement>(".bubbles"),
  headAt: (id) => cafe?.headAt(id) ?? null,
  send: (text, scope) => net.say(text, scope),
  seated: () => status?.phase === "seated",
  online: () => net.online,
});
afterStatus = chat.refresh;

// ── names over heads ──
const stage = $<HTMLElement>(".stage");

// ── first person, and the camcorder (which puts you in first person while it's up) ──
const fpBtn = $<HTMLButtonElement>('[data-action="fp"]');
const camBtn = $<HTMLButtonElement>('[data-action="camcorder"]');
let firstPerson = false;
const placeNow = () => (place === "cafe" ? cafe : here);
const applyFp = () => {
  placeNow()?.setFirstPerson(firstPerson || camcorder.on);
  fpBtn.setAttribute("aria-pressed", String(firstPerson));
};
const camcorder = createCamcorder(stage, {
  lens: () => placeNow()?.lens ?? null,
  where: () => (place === "cafe" ? "café" : visiting ? `${visiting.name}'s room` : "your room"),
  held: (on) => {
    holding = on;
    camBtn.setAttribute("aria-pressed", String(on));
    stage.classList.toggle("filming", on);
    cafe?.setLook(withKit(lookNow));
    here?.setLook(withKit(lookNow));
    net.look(withKit(lookNow));
    applyFp();
  },
  note: (t) => chat.note(t),
});
fpBtn.addEventListener("click", () => {
  firstPerson = !firstPerson;
  applyFp();
});
camBtn.addEventListener("click", () => {
  if (laptop.isOpen) openLaptop(false);
  camcorder.set(!camcorder.on);
});
// c picks the camcorder up or puts it away, v for first person
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || laptop.isOpen || (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
  if (e.key === "c" || e.key === "C") camBtn.click();
  else if (e.key === "v" || e.key === "V") fpBtn.click();
});
const namesBtn = $<HTMLButtonElement>('[data-action="names"]');
const tags = createNameTags({
  layer: $<HTMLElement>(".nametags"),
  headAt: (id) => cafe?.headAt(id) ?? null,
  people: function* () {
    for (const id of cafe?.peerIds() ?? []) yield [id, names.get(id) ?? "guest", titleLabel(cafe?.lookOf(id)?.title)];
  },
});
const paintNames = () => {
  stage.dataset.names = tags.on ? "on" : "off";
  namesBtn.setAttribute("aria-pressed", String(tags.on));
  namesBtn.title = tags.on ? "hide names" : "show names";
};
namesBtn.addEventListener("click", () => {
  tags.set(!tags.on);
  paintNames();
});
paintNames();
namesBtn.hidden = !url;

// ── music ──
// a shared queue of youtube videos and the café's own tapes (generated in the
// browser). the server keeps the order and start times and does the youtube
// searching; on your own the queue runs here, with tapes only.
const QUEUE_EACH = 2;
const QUEUE_MAX = 12;
let music: MusicState = { now: null, queue: [], skew: 0 };
let tapes: MusicPlayer | null = null;
const screenEl = $<HTMLElement>(".screen");
const screen = new YouTubeScreen($<HTMLElement>(".screenMount"));
screen.onError = () => chat.note("that video won't play here");
// a queue that runs in this browser: the room's when there's no server, and
// your private one ("just me"), which only you hear
type Local = { state: MusicState; next: number; timer: number };
const solo: Local = { state: { now: null, queue: [], skew: 0 }, next: 1, timer: 0 };
const priv: Local = { state: { now: null, queue: [], skew: 0 }, next: 1, timer: 0 };
const PRIVATE_MAX = 50;
type Mode = "room" | "me";
let mode: Mode = localStorage.getItem("sukepuyagi.musicMode") === "me" ? "me" : "room";
const roomMusic = () => (net.online ? music : solo.state);
const active = () => (mode === "me" ? priv.state : roomMusic());
const myId = () => net.id ?? 0;
friends.sendAsk = (m) => net.friend(m);
musicHub.queue = (kind, id, video) => queueSong(kind, id, video);
musicHub.find = (q) => {
  if (!url || !net.online) return false;
  net.find(q);
  return true;
};
musicHub.look = (id) => {
  if (!url || !net.online) return false;
  net.video(id);
  return true;
};
social.send = (m) => net.raw(m);
profiles.send = (m) => net.raw(m);
social.me = myId;
friends.sendStatus = (st) => net.status(st);
friends.here = () => [...names].filter(([pid]) => pid !== net.id).map(([pid, name]) => ({ id: pid, name }));
friends.signedIn = () => aura.server;
const isMine = (s: Song) => mode === "me" || s.byId === myId();
const mine = () => (mode === "me" ? 0 : roomMusic().queue.filter((s) => s.byId === myId()).length);
const setMusic = (m: MusicState, live: boolean) => {
  // say who put something on, so the queue feels like people
  if (live) {
    const known = new Set([music.now?.k, ...music.queue.map((s) => s.k)]);
    for (const s of m.queue) if (!known.has(s.k) && s.byId !== myId()) chat.note(`${s.by} queued ${s.title}`);
  }
  music = m;
  applyMusic();
};
const listening = () => sound.mix.music.on;
const applyMusic = () => {
  const playing = active();
  const now = playing.now;
  // server time to this clock
  const at = (now?.at ?? 0) - playing.skew;
  const ctx = sound.context;
  const out = sound.musicOut;
  if (!tapes && ctx && out) tapes = new MusicPlayer(ctx, out);
  tapes?.play(now?.kind === "tape" ? now.id : null, at);
  // youtube's player has to be on screen while it plays, so the screen and
  // the sound come and go together
  const yt = now?.kind === "yt" && listening() && !!ctx;
  screenEl.hidden = !yt;
  screen.play(yt ? now.id : null, at);
  screen.setVolume(sound.mix.master ? sound.mix.music.volume ** 2 : 0);
  $<HTMLElement>(".screenTitle").textContent = yt ? now.title : "";
  placeScreen();
  paintMusic();
};
sound.onStart = applyMusic;
$<HTMLButtonElement>(".screenHide").addEventListener("click", () => {
  sound.set("music", { on: false });
  paintMixer();
  applyMusic();
});
const localNext = (l: Local) => {
  clearTimeout(l.timer);
  const song = l.state.queue.shift() ?? null;
  l.state = { ...l.state, now: song && { ...song, at: Date.now() + 1500 }, skew: 0 };
  if (l.state.now) l.timer = window.setTimeout(() => localNext(l), 1500 + l.state.now.len * 1000);
  applyMusic();
};
const queueSong = (kind: Song["kind"], id: string, video?: Video) => {
  sound.start();
  const tape = kind === "tape" ? trackById(id) : undefined;
  const song = tape
    ? { kind, id, title: tape.name, channel: "café tapes", len: tape.len }
    : video && { kind, id, title: video.title, channel: video.channel, len: video.len };
  if (!song) return;
  if (mode === "me") {
    if (priv.state.queue.length >= PRIVATE_MAX) return;
    priv.state.queue.push({ k: priv.next++, ...song, by: nameNow, byId: myId() });
    if (priv.state.now) applyMusic();
    else localNext(priv);
    return;
  }
  if (mine() >= QUEUE_EACH || roomMusic().queue.length >= QUEUE_MAX) return;
  if (net.online) return net.queue(kind, id);
  // no server: tapes only, and the queue runs here
  if (kind !== "tape") return;
  solo.state.queue.push({ k: solo.next++, ...song, by: nameNow, byId: myId() });
  if (solo.state.now) applyMusic();
  else localNext(solo);
};
const dropSong = (k: number) => {
  if (mode === "room" && net.online) return net.drop(k);
  const l = mode === "me" ? priv : solo;
  if (l.state.now?.k === k) localNext(l);
  else {
    l.state.queue = l.state.queue.filter((s) => s.k !== k);
    applyMusic();
  }
};

const musicNow = $<HTMLElement>(".musicNow");
const musicQueue = $<HTMLElement>(".musicQueue");
const musicFind = $<HTMLFormElement>(".musicFind");
const musicNote = $<HTMLElement>(".musicNote");
const musicResults = $<HTMLElement>(".musicResults");
const musicTapes = $<HTMLButtonElement>(".musicTapes");
const musicPick = $<HTMLElement>(".musicPick");
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const el = (tag: string, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const dropButton = (k: number, label: string) => {
  const b = el("button", "drop", label) as HTMLButtonElement;
  b.type = "button";
  b.addEventListener("click", () => dropSong(k));
  return b;
};
const pickButton = (title: string, sub: string, len: number, onPick: () => void) => {
  const li = document.createElement("li");
  const b = el("button", "pick") as HTMLButtonElement;
  b.type = "button";
  const what = el("span", "what");
  what.append(el("span", "title", title));
  if (sub) what.append(el("span", "by", sub));
  b.append(what, el("span", "len", mmss(len)));
  b.addEventListener("click", onPick);
  li.append(b);
  return li;
};
const byWho = (s: { by: string; byId: number }) => (s.byId === myId() ? "you" : s.by);

// the café's tapes, in their own folder
for (const t of TRACKS) musicPick.append(pickButton(t.name, "", t.len, () => queueSong("tape", t.id)));
musicTapes.addEventListener("click", () => {
  musicPick.hidden = !musicPick.hidden;
  musicTapes.setAttribute("aria-expanded", String(!musicPick.hidden));
});

// youtube search goes through the server, which holds the api key
let asked = "";
if (!url) musicFind.hidden = true;
musicFind.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = musicFind.querySelector("input")!.value.trim().toLowerCase();
  if (!q) return;
  if (!net.online) {
    musicNote.hidden = false;
    musicNote.textContent = "search needs the café to be open";
    return;
  }
  asked = q;
  musicNote.hidden = false;
  musicNote.textContent = "searching…";
  musicResults.replaceChildren();
  net.find(q);
});
function showFound(q: string, items: Video[], error?: string) {
  if (q !== asked) return;
  musicNote.hidden = !error && items.length > 0;
  musicNote.textContent = error ?? (items.length ? "" : "nothing found that can play here");
  musicResults.replaceChildren(
    ...items.map((v) =>
      pickButton(v.title, v.channel, v.len, () => {
        queueSong("yt", v.id, v);
        musicResults.replaceChildren();
        musicNote.hidden = true;
        musicFind.querySelector("input")!.value = "";
      }),
    ),
  );
  paintMusic();
}

const paintBar = () => {
  const bar = musicNow.querySelector<HTMLElement>(".bar i");
  const m = active();
  if (!bar || !m.now) return;
  const elapsed = (Date.now() - ((m.now.at ?? 0) - m.skew)) / 1000;
  bar.style.width = `${Math.min(100, Math.max(0, (elapsed / m.now.len) * 100))}%`;
};
const modeNote = $<HTMLElement>(".musicModeNote");
for (const b of document.querySelectorAll<HTMLButtonElement>(".musicMode button"))
  b.addEventListener("click", () => {
    mode = b.dataset.mode as Mode;
    localStorage.setItem("sukepuyagi.musicMode", mode);
    musicResults.replaceChildren();
    musicNote.hidden = true;
    applyMusic();
  });
function paintMusic() {
  const m = active();
  for (const b of document.querySelectorAll<HTMLButtonElement>(".musicMode button")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  const room = roomMusic().now;
  modeNote.textContent =
    mode === "me"
      ? `only you hear this; the café's music is off for you.${room ? ` the café is playing ${room.title}.` : ""}`
      : net.online
        ? "everyone in the café hears this."
        : "you're on your own, so it's just the café tapes for now.";
  musicNow.replaceChildren();
  if (m.now) {
    const line = el("div", "line");
    line.append(el("span", "song", m.now.title));
    if (isMine(m.now)) line.append(dropButton(m.now.k, "skip"));
    else if (mode === "room" && net.online && m.skip) {
      // someone else's song: vote to skip it (half the room, rounded up, skips it)
      const voted = net.id !== null && m.skip.votes.includes(net.id);
      const b = el("button", "drop", `${voted ? "voted to skip" : "vote skip"} ${m.skip.votes.length}/${m.skip.need}`) as HTMLButtonElement;
      b.type = "button";
      b.setAttribute("aria-pressed", String(voted));
      b.title = voted ? "take your vote back" : "skip it when enough people agree";
      const k = m.now.k;
      b.addEventListener("click", () => net.skip(k));
      line.append(b);
    }
    const bar = el("div", "bar");
    bar.append(el("i", ""));
    musicNow.append(line, el("span", "by", mode === "me" ? m.now.channel : `${m.now.channel} · queued by ${byWho(m.now)}`), bar);
    paintBar();
  } else musicNow.append(el("span", "idle", "nothing playing"));
  musicQueue.replaceChildren(
    ...m.queue.map((s) => {
      const li = el("li", "");
      const what = el("span", "");
      what.append(s.title);
      if (mode === "room") what.append(el("span", "by", ` · ${byWho(s)}`));
      li.append(what);
      if (isMine(s)) li.append(dropButton(s.k, "remove"));
      return li;
    }),
  );
  const full = mode === "me" ? m.queue.length >= PRIVATE_MAX : mine() >= QUEUE_EACH || m.queue.length >= QUEUE_MAX;
  for (const b of document.querySelectorAll<HTMLButtonElement>(".music .pick")) b.disabled = full;
  const why = el("li", "full", mode === "room" && mine() >= QUEUE_EACH ? "two of yours are waiting" : "the queue is full");
  musicQueue.querySelector(".full")?.remove();
  if (full) musicQueue.append(why);
}
// ── the laptop ──
const timer = new Pomodoro();
// the timer in the tab's title, so it's there while you're on other tabs:
// counting down, or paused part way. otherwise just the café's name
const BASE_TITLE = document.title;
const showTimerTitle = () => {
  const left = Math.ceil(timer.left);
  const started = timer.running || left < timer.total;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const title = started ? `${clock} ${PHASE_NAME[timer.phase]}${timer.running ? "" : " (paused)"} · ${BASE_TITLE}` : BASE_TITLE;
  if (document.title !== title) document.title = title;
};
setInterval(showTimerTitle, 1000);
showTimerTitle();
// a soft two-note bell when a timer phase ends
const chime = (up: boolean) => {
  const ctx = sound.context;
  if (!ctx || !sound.mix.master) return;
  const t0 = ctx.currentTime;
  (up ? [659.3, 987.8] : [987.8, 659.3]).forEach((f, i) => {
    const t = t0 + i * 0.32;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
    g.connect(ctx.destination);
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(g);
    o.start(t);
    o.stop(t + 2.3);
  });
};
timer.onEnd = (ended, next, task) => {
  if (timer.settings.chime) chime(next === "focus");
  if (ended === "focus") stats.session();
  const say = ended === "focus" ? (task ? `focus done: ${task}. time for a break` : "time for a break") : "back to it";
  chat.note(say);
  if (laptop.isOpen) laptop.notify(say);
};
const laptopEl = $<HTMLElement>(".laptop");
let laptopReady: ReturnType<typeof createLaptop> | null = null;
const laptop = createLaptop({
  root: laptopEl,
  kit,
  timer,
  onKit: (k) => {
    cafe?.setLook(withKit(lookNow));
    cafe?.setScreenTint(wallpaperTint(k.wallpaper));
    net.look(withKit(lookNow));
  },
  onOpen: (on) => {
    laptopBtn.setAttribute("aria-expanded", String(on));
    if (on) {
      sound.start();
      if (wardrobe.dataset.open === "true") setEditing(false);
      mixer.dataset.open = "false";
      soundBtn.setAttribute("aria-expanded", "false");
      chat.open(false);
    }
    if (on) camcorder.set(false);
    if (place === "cafe") cafe?.focusLaptop(on);
    cafe?.setMovable(!on && wardrobe.dataset.open !== "true");
  },
  onLayout: () => placeScreen(),
  onFull: () => applyFrameRates(),
  onShow: (app) => {
    if (app === "games") board.paint();
  },
  audio: () => sound.context,
  vault,
  openAccount: () => {
    openLaptop(false);
    setEditing(true);
    $<HTMLButtonElement>('.wardrobe [data-tab="account"]').click();
  },
  signedIn: () => aura.server,
  aura,
  cafeSettings: () => {
    soundBtn.click();
    return mixer.dataset.open === "true";
  },
});
laptopReady = laptop;
const stats = startStats(vault, { seated: () => !!cafe?.seated, focusing: () => timer.running && timer.phase === "focus" });
startReminders(vault, (text) => {
  chat.note(text);
  if (laptop.isOpen) laptop.notify(text);
});

// ── settings that reach the whole café: frame rate, text size, motion ──
function applyFrameRates() {
  const r = frameRates(settings.value, laptop.isOpen && laptop.full);
  cafe?.setFrameRates(r.focused, r.background);
  here?.setRates();
}
const applySettings = () => {
  const s = settings.value;
  document.documentElement.style.setProperty("--text-scale", s.textSize === "small" ? "0.9" : s.textSize === "large" ? "1.15" : "1");
  stage.dataset.motion = reduceMotion(s) ? "less" : "full";
  applyFrameRates();
};
settings.onChange(applySettings);
applySettings();
if (import.meta.env.DEV) Object.assign(window, { settings });
openLaptop = (on) => {
  // at your table in the café, or at your desk at home
  if (on && !cafe?.seated && (place !== "home" || visiting)) return;
  laptop.open(on);
};
laptopBtn.addEventListener("click", () => openLaptop(!laptop.isOpen));

// the video sits on the laptop's screen while it's open, in the café's corner otherwise
function placeScreen() {
  const r = laptopReady?.slot() ?? null;
  screenEl.dataset.docked = String(!!r);
  screenEl.style.left = r ? `${r.left}px` : "";
  screenEl.style.top = r ? `${r.top}px` : "";
  screenEl.style.width = r ? `${r.width}px` : "";
  screenEl.style.height = r ? `${r.height}px` : "";
}
window.addEventListener("resize", placeScreen);

paintMusic();
if (import.meta.env.DEV) Object.assign(window, { sound, music: () => music, screen, laptop, timer });
window.setInterval(() => {
  if (mixer.dataset.open === "true") paintBar();
}, 1000);
if (import.meta.env.DEV) Object.assign(window, { net });

const editor = createEditor(
  wardrobe,
  loadLook(),
  aura,
  {
    get: () => nameNow,
    set: (name) => {
      nameNow = name;
      saveName(name);
      net.name(name);
    },
  },
  (look) => {
    lookNow = look;
    here?.setLook(withKit(look));
    cafe?.setLook(withKit(look));
    net.look(withKit(look));
  },
  () => setEditing(false),
  accountPane.pane,
);
const setEditing = (on: boolean) => {
  editor.open(on);
  cafe?.setMovable(!on && !laptop.isOpen);
  youBtn.setAttribute("aria-expanded", String(on));
  if (on) {
    mixer.dataset.open = "false";
    soundBtn.setAttribute("aria-expanded", "false");
  }
  cafe?.editLook(on ? (narrow.matches ? "bottom" : "side") : null);
};
youBtn.addEventListener("click", () => {
  // from the settings over the laptop: the wardrobe is out in the café
  if (laptop.isOpen) openLaptop(false);
  setEditing(wardrobe.dataset.open !== "true");
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && laptop.isOpen) openLaptop(false);
  else if (e.key === "Escape" && wardrobe.dataset.open === "true") setEditing(false);
  else if (e.key === "Escape" && mixer.dataset.open === "true") soundBtn.click();
  else if (e.key === "Escape" && chat.isOpen) chat.open(false);
  // enter anywhere (not in a field) opens the chat and puts you in the input
  else if (e.key === "Enter" && url && !laptop.isOpen && !(e.target as HTMLElement).closest?.("input, button, textarea")) {
    e.preventDefault();
    chat.open(true);
  }
});

// ── tavli, in the laptop's games app ──
const gamesApp = $<HTMLElement>(".gamesApp");
const board = createTavli({
  root: gamesApp,
  myId: () => net.id,
  send: (msg) => net.tavli(msg),
  online: () => net.online && cafe?.yourSeat != null,
});

// ── ordering at the counter ──
const menu = $<HTMLElement>(".menu");
const orderBtn = $<HTMLButtonElement>('[data-action="order"]');
const menuList = $<HTMLUListElement>(".menuList");
const menuNote = $<HTMLElement>(".menuNote");
const menuFinish = $<HTMLButtonElement>(".menuFinish");
const menuTitle = $<HTMLElement>(".menuHead span");
// what each place serves, and how it hands it over
const STATIONS: Record<"counter" | "coffee" | "vending", { title: string; items: DrinkId[]; button: string; making: (n: string) => string; done: (n: string) => string }> = {
  counter: { title: "menu", items: MENU.map((m) => m.id), button: "order", making: (n) => `the barista is making your ${n}…`, done: (n) => `here's your ${n}.` },
  coffee: { title: "coffee machine", items: ["latte", "cappuccino"], button: "coffee", making: (n) => `the machine grinds and pours your ${n}…`, done: (n) => `your ${n} is ready.` },
  vending: { title: "vending machine", items: ["mr-brown", "diet-coke"], button: "vending", making: () => `clunk…`, done: (n) => `a cold ${n} drops out.` },
};
const stationNow = () => STATIONS[cafe?.station ?? "counter"];
const wearDrink = (d: DrinkId | null) => {
  drink = d;
  cafe?.setLook(withKit(lookNow));
  net.look(withKit(lookNow));
};
const paintMenu = () => {
  const busy = !!cafe?.making;
  const here = STATIONS[cafe?.station ?? "counter"];
  menuTitle.textContent = here.title;
  for (const b of menuList.querySelectorAll<HTMLButtonElement>("button")) {
    b.closest("li")!.hidden = !here.items.includes(b.dataset.drink as DrinkId);
    b.disabled = busy;
    b.setAttribute("aria-pressed", String(b.dataset.drink === drink));
  }
  menuFinish.hidden = !drink || busy;
};
for (const item of MENU) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.drink = item.id;
  b.textContent = item.name;
  const small = document.createElement("small");
  small.textContent = item.note;
  b.append(small);
  b.addEventListener("click", () => {
    const here = stationNow();
    if (!cafe?.order(() => {
      wearDrink(item.id);
      menuNote.textContent = here.done(item.name);
      paintMenu();
    }))
      return;
    menuNote.textContent = here.making(item.name);
    paintMenu();
  });
  li.append(b);
  menuList.append(li);
}
menuFinish.addEventListener("click", () => {
  if (drink) menuNote.textContent = `you finished your ${drinkName(drink)}.`;
  wearDrink(null);
  paintMenu();
});
const openMenu = (on: boolean) => {
  menu.dataset.open = String(on);
  orderBtn.setAttribute("aria-expanded", String(on));
  if (on) {
    if (wardrobe.dataset.open === "true") setEditing(false);
    if (!cafe?.making) menuNote.textContent = drink ? `you have a ${drinkName(drink)}.` : "";
    paintMenu();
  }
};
orderBtn.addEventListener("click", () => openMenu(menu.dataset.open !== "true"));
$<HTMLButtonElement>('[data-menu="close"]').addEventListener("click", () => openMenu(false));
// back to the café door in one go, from anywhere outside
const homeBtn = $<HTMLButtonElement>('[data-action="home"]');
const paintHome = () => (homeBtn.hidden = !cafe?.away);
homeBtn.addEventListener("click", () => {
  cafe?.goHome();
  paintHome();
});
// the order button shows up by the counter; walk away and the menu closes
setInterval(() => {
  paintHome();
  const near = !!cafe?.station;
  orderBtn.hidden = !near;
  if (near) orderBtn.textContent = stationNow().button;
  if (near && menu.dataset.open === "true" && !cafe?.making) paintMenu();
  if (!near && menu.dataset.open === "true" && !cafe?.making) openMenu(false);
}, 250);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.dataset.open === "true") openMenu(false);
});
if (import.meta.env.DEV) Object.assign(window, { wearDrink });

viewBtn.addEventListener("click", () => cafe?.setView(cafe.view === "seat" ? "room" : "seat"));

// ── sound ──
// browsers need a gesture first; any click or key in the café starts it
const wake = () => sound.start();
window.addEventListener("pointerdown", wake);
window.addEventListener("keydown", wake);

soundBtn.addEventListener("click", () => {
  const open = mixer.dataset.open !== "true";
  if (open && wardrobe.dataset.open === "true") setEditing(false);
  mixer.dataset.open = String(open);
  soundBtn.setAttribute("aria-expanded", String(open));
});

const paintMixer = () => {
  mixer.dataset.master = String(sound.mix.master);
  masterBtn.textContent = sound.mix.master ? "on" : "off";
  for (const row of mixer.querySelectorAll<HTMLElement>(".row")) {
    const c = row.dataset.channel as Channel;
    row.dataset.on = String(sound.mix[c].on);
    row.querySelector("input")!.value = String(sound.mix[c].volume);
  }
};
masterBtn.addEventListener("click", () => {
  sound.setMaster(!sound.mix.master);
  paintMixer();
  applyMusic();
});
for (const row of mixer.querySelectorAll<HTMLElement>(".row")) {
  const c = row.dataset.channel as Channel;
  row.querySelector("button")!.addEventListener("click", (e) => {
    e.preventDefault();
    sound.set(c, { on: !sound.mix[c].on });
    paintMixer();
    if (c === "music") applyMusic();
  });
  row.querySelector("input")!.addEventListener("input", (e) => {
    sound.set(c, { volume: Number((e.target as HTMLInputElement).value), on: true });
    paintMixer();
    if (c === "music") applyMusic();
  });
}
paintMixer();

// ── picture in picture, voice at your table, an invitation link ──
const pipBtn = $<HTMLButtonElement>('[data-action="pip"]');
const pip = createPip((fn) => cafe?.onFrame(fn), (on) => (pipBtn.textContent = on ? "close the small window" : "picture in picture"));
pipBtn.hidden = !pipSupported();
pipBtn.addEventListener("click", () => void pip.toggle(canvas));
const voice = createVoice({
  me: () => net.id,
  toggle: (on) => net.voice(on),
  send: (to, data) => net.rtc(to, data),
  changed: (v) => {
    voiceBtn.setAttribute("aria-pressed", String(v.on));
    voiceBtn.textContent = !v.on ? "voice at my table" : `stop voice · ${v.peers} connected`;
    muteBtn.hidden = !v.on;
    muteBtn.textContent = v.muted ? "unmute" : "mute";
  },
});
leaveVoice = () => voice.stop();
muteBtn.addEventListener("click", () => voice.mute());
voiceBtn.addEventListener("click", async () => {
  if (!voice.on) {
    if (!confirm("talk with the others at your table who also turn voice on? it goes straight between your browsers, so they can see your network address.")) return;
    try {
      await voice.start();
    } catch {
      chat.note("the microphone wasn't allowed, so voice stayed off.");
    }
  } else voice.stop();
});
inviteBtn.addEventListener("click", async () => {
  const table = mySeat === null ? null : (TABLES as string[])[mySeat];
  if (!table) return;
  const link = `${location.origin}${location.pathname}?table=${encodeURIComponent(table)}`;
  try {
    await navigator.clipboard.writeText(link);
    chat.note("a link to your table is copied: paste it to a friend, in discord or anywhere.");
  } catch {
    chat.note(`a link to your table: ${link}`);
  }
});

// ── places: the café, or your own room. only the one you're in is drawn;
// the café waits paused while you're home ──
const HOME_KEY = "sukepuyagi.home";
let homeWait: ((l: Layout) => void) | null = null;
const signedHome = () => aura.server && net.online;
function localHome(): Layout {
  try {
    const raw = localStorage.getItem(HOME_KEY);
    if (raw) return cleanLayout(JSON.parse(raw), homeLink.owned);
  } catch {}
  return STARTER;
}
const homeLink: HomeLink = {
  load: () =>
    new Promise((resolve) => {
      if (!signedHome()) return resolve(localHome());
      homeWait = resolve;
      net.home({ a: "get" });
      setTimeout(() => homeWait === resolve && ((homeWait = null), resolve(localHome())), 5000);
    }),
  save: (layout) => {
    if (signedHome()) net.home({ a: "save", layout });
    else
      try {
        localStorage.setItem(HOME_KEY, JSON.stringify(layout));
      } catch {}
  },
  owned: (item) => aura.owned.has(item as SpecialId),
  price: (item) => PRICES[item as SpecialId] ?? 0,
  buy: (item, done) => aura.buy(item as SpecialId, done),
  look: () => withKit(lookNow),
  onOwned: (fn) => {
    let on = true;
    aura.onChange(() => on && fn());
    return () => (on = false);
  },
  shelf: () => shelfNow(),
  playTape: (i) => {
    const m = mixesNow()[i];
    if (!m) return;
    void import("./laptop/apps/mixtapes").then(({ playMix }) => {
      playMix(m);
      chat.note(`put on ${m.name || "a mixtape"}.`);
    });
  },
  openLaptop: () => openLaptop(true),
  door: null,
  setDoor: (d) => net.door(d),
  letIn: (publicId, yes) => friends.letIn(publicId, yes),
  step: (x, z, yaw, sit) => net.homePos(x, z, yaw, sit),
};

// ── your shelves: your mixtapes, and the songs on them as records. visitors
// see names and colours only, kept on the server when they change ──
const TAPE_IDS = new Set(TRACKS.map((t) => t.id));
const mixes = vault.collection<Mixtape>("mix", (r) => cleanMix(r, TAPE_IDS));
const mixesNow = () => mixes.all().sort((a, b) => b.at - a.at);
function shelfNow(): Shelf {
  const all = mixesNow();
  const records = new Map<string, { title: string; channel: string }>();
  for (const m of all) for (const t of m.tracks) if (records.size < SHELF_MAX && !records.has(t.title)) records.set(t.title, { title: t.title, channel: t.channel ?? "" });
  return cleanShelf({ tapes: all.map((m) => ({ name: m.name, color: m.cover.color, ink: m.cover.ink, pattern: m.cover.pattern })), records: [...records.values()] });
}
let shelfTimer = 0;
mixes.onChange(() => {
  clearTimeout(shelfTimer);
  shelfTimer = window.setTimeout(() => {
    const s = shelfNow();
    if (!visiting) here?.setShelf(s);
    if (signedHome()) net.home({ a: "shelf", shelf: s });
  }, 800);
});

// ── visits: the door, the bell, invitations, and who's in the room ──
let doorNow: Door = "closed";
// the server's said how your door is (so you're signed in)
let doorKnown = false;
let folkNow: Folk[] = [];
// whose room you're in, when it isn't yours
let visiting: { publicId: string; name: string } | null = null;
const VISIT_END: Record<string, string> = { left: "they've gone out, so back to the café.", closed: "they've closed their door, so back to the café.", gone: "you couldn't get back in, so back to the café." };
function onApt(m: any) {
  if (m.t === "door") {
    doorNow = m.door;
    doorKnown = !m.guest;
    if (!m.guest && !visiting) here?.setDoor(m.door);
  } else if (m.t === "doorbell") {
    friends.rang(String(m.publicId), String(m.name));
    if (place === "home" && !visiting) here?.ring(String(m.publicId), String(m.name));
    const line = `${m.name} rang your bell.${place === "home" ? "" : " answer in regulars on your laptop."}`;
    chat.note(line);
    if (laptop.isOpen) laptop.notify(line);
    chime(false);
  } else if (m.t === "invited") {
    const line = `${m.name} invited you over. go over from regulars on your laptop.`;
    chat.note(line);
    if (laptop.isOpen) laptop.notify(line);
  } else if (m.t === "homeok") friends.said(m.a === "rang" ? `rang ${m.name}'s bell.` : `invited ${m.name} over.`);
  else if (m.t === "visiting" && m.host) {
    folkNow = [];
    void travel("home", { publicId: String(m.host.publicId), name: String(m.host.name), layout: cleanLayout(m.layout ?? STARTER, () => true), shelf: cleanShelf(m.shelf) });
  } else if (m.t === "homefolk") {
    folkNow = Array.isArray(m.people) ? m.people : [];
    here?.setFolk(folkNow, net.id);
  } else if (m.t === "homepos" && Number.isInteger(m.id)) here?.stepOf(m.id, m);
  else if (m.t === "visitroom" && visiting) here?.setLayout(cleanLayout(m.layout, () => true));
  else if (m.t === "visitend" && visiting) {
    chat.note(VISIT_END[m.why] ?? VISIT_END.left);
    void travel("cafe");
  }
}
const roomBtn = $<HTMLButtonElement>('[data-action="apartment"]');
const toCafeBtn = $<HTMLButtonElement>('[data-action="tocafe"]');
let trip = 0;
const rates = () => ({ ...frameRates(settings.value, laptop.isOpen && laptop.full), lowPower: settings.value.lowPower, reduceMotion: reduceMotion(settings.value) });
// to the café, your room, or (with visit) a friend's room the server let you into
async function travel(to: "cafe" | "home", visit?: { publicId: string; name: string; layout: Layout; shelf: Shelf }) {
  if (to === place && !visit && !visiting) return;
  if (visit && visiting?.publicId === visit.publicId) return;
  const mine = ++trip;
  const from = place;
  place = to;
  visiting = visit ? { publicId: visit.publicId, name: visit.name } : null;
  net.visiting(visiting?.publicId ?? null);
  stage.dataset.place = to;
  roomBtn.hidden = to === "home" && !visit;
  // your laptop: at your table in the café, anywhere in your own room
  laptopBtn.hidden = to === "home" ? !!visit : !cafe?.seated;
  toCafeBtn.hidden = to === "cafe";
  openLaptop(false);
  // whatever was being filmed stops at the door
  camcorder.dropped();
  // from one room to another: the last one goes first
  here?.leave();
  here = null;
  if (to === "home") {
    if (from === "cafe") {
      setEditing(false);
      leaveVoice();
      cafe?.pause(true);
      sound.hushCafe(true);
    }
    // the server already moved you into a friend's room
    if (!visit) {
      folkNow = [];
      net.place("home");
      if (signedHome()) {
        net.door(null);
        net.home({ a: "shelf", shelf: shelfNow() });
      }
    }
    homeLink.door = signedHome() || doorKnown ? doorNow : null;
    let entered: Room;
    try {
      const { enterApartment } = await import("./places/apartment");
      entered = await enterApartment(stage, homeLink, { visit, rates });
    } catch (err) {
      console.error("room:", err);
      stage.querySelector(".place")?.remove();
      chat.note("your room wouldn't open just now.");
      if (mine === trip) void travel("cafe");
      return;
    }
    // changed your mind while it was loading
    if (mine !== trip) entered.leave();
    else {
      here = entered;
      here.setFolk(folkNow, net.id);
      applyFp();
      // the server may have said how the door is while the room was loading
      if (doorKnown && !visit) here.setDoor(doorNow);
    }
  } else {
    folkNow = [];
    sound.hushCafe(false);
    net.place("cafe");
    cafe?.pause(false);
    applyFp();
    // back to the seat you had, if it's still free
    const seat = cafe?.yourSeat ?? null;
    if (seat !== null) net.seat(seat);
  }
}
roomBtn.addEventListener("click", () => void travel("home"));
// reloaded while at home: straight back there (a visit comes back through the server)
if (net.startsHome) void travel("home");
toCafeBtn.addEventListener("click", () => void travel("cafe"));

// hand focus back after a hud click so the canvas keeps the keyboard
document.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest(".tools, .mixer, .wardrobe") && !(e.target as HTMLElement).closest("input")) setTimeout(() => (document.activeElement as HTMLElement | null)?.blur?.(), 0);
});
