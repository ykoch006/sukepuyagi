import { createCafe, type Status } from "./cafe/cafe";
import { Ambience, type Channel } from "./cafe/audio";
import { createEditor } from "./editor";
import { loadLook } from "./cafe/wardrobe";
import { Aura } from "./cafe/aura";
import { createNet, serverUrl, type MusicState } from "./net";
import { MusicPlayer, TRACKS, trackById } from "./cafe/music";
import { createChat } from "./chat";
import { loadName, saveName } from "./names";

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
const showWhere = () => {
  if (!status) return;
  if (status.phase === "arriving") where.textContent = "at the door";
  else if (status.phase === "walking") where.textContent = `heading to the ${status.seat}`;
  else {
    const mins = Math.floor((performance.now() - seatedAt) / 60000);
    const time = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
    where.textContent = `${status.seat} · ${time}`;
  }
};
setInterval(showWhere, 15000);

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
      viewBtn.textContent = s.view === "seat" ? "room view" : "seat view";
      viewBtn.hidden = s.phase !== "seated";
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
  );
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
const net = createNet(url, () => lookNow, () => nameNow, {
  welcome: (_id, peers, history, m) => {
    openShutter();
    setMusic(m, false);
    cafe?.setPeers(peers);
    cafe?.setAsk((seat) => net.seat(seat));
    // keep the seat you took while on your own, if nobody else has it
    const mine = cafe?.yourSeat ?? null;
    if (mine !== null) net.seat(mine);
    names.clear();
    for (const p of peers) names.set(p.id, p.name);
    chat.clear();
    for (const line of history) chat.add(line, false, false);
    chat.note(peers.length ? `you're in. ${peers.length === 1 ? "one other person is" : `${peers.length} others are`} here.` : "you're in. nobody else is here yet.");
    chat.refresh();
    showCount();
  },
  join: (p) => {
    cafe?.addPeer(p.id, p.look);
    names.set(p.id, p.name);
    chat.note(`${p.name} came in`);
    showCount();
  },
  leave: (id) => {
    cafe?.removePeer(id);
    chat.dropBubble(id);
    const name = names.get(id);
    names.delete(id);
    if (name) chat.note(`${name} left`);
    showCount();
  },
  look: (id, look) => cafe?.peerLook(id, look),
  name: (id, name) => {
    if (id === net.id) return;
    const was = names.get(id);
    names.set(id, name);
    if (was) chat.note(`${was} is now ${name}`);
  },
  seat: (id, seat) => {
    if (id === net.id) {
      if (seat !== null) cafe?.confirmSeat(seat);
    } else cafe?.peerSeat(id, seat);
  },
  said: (line) => chat.add(line, line.id === net.id),
  hush: (about) => chat.note(about === "queue" ? "two of your songs are already waiting" : "slow down a little"),
  music: (m) => setMusic(m, true),
  deny: () => {
    prompt.hidden = false;
    prompt.textContent = "someone just took that seat";
  },
  offline: () => {
    setMusic({ now: null, queue: [], skew: 0 }, false);
    cafe?.clearPeers();
    cafe?.setAsk(null);
    names.clear();
    chat.note("lost the connection. trying again…");
    chat.refresh();
    showCount();
  },
  full: () => {
    openShutter();
    chat.note("the café is full right now. trying again in a bit…");
  },
});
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

// ── music ──
// the room's queue lives on the server; on your own it runs here instead.
// each song is generated in the browser, so all that travels is which one and when.
const QUEUE_EACH = 2;
const QUEUE_MAX = 12;
let music: MusicState = { now: null, queue: [], skew: 0 };
let player: MusicPlayer | null = null;
const solo = { next: 1, timer: 0 };
const myId = () => net.id ?? 0;
const mine = () => music.queue.filter((s) => s.byId === myId()).length;
const nameOf = (track: string) => trackById(track)?.name ?? track;
const setMusic = (m: MusicState, live: boolean) => {
  clearTimeout(solo.timer);
  // say who put something on, so the queue feels like people
  if (live) {
    const known = new Set([music.now?.k, ...music.queue.map((s) => s.k)]);
    for (const s of m.queue) if (!known.has(s.k) && s.byId !== myId()) chat.note(`${s.by} queued ${nameOf(s.track)}`);
  }
  music = m;
  applyMusic();
};
const applyMusic = () => {
  const ctx = sound.context;
  const out = sound.musicOut;
  if (!player && ctx && out) player = new MusicPlayer(ctx, out);
  // server time to this clock
  player?.play(music.now?.track ?? null, (music.now?.at ?? 0) - music.skew);
  paintMusic();
};
sound.onStart = applyMusic;
const soloNext = () => {
  clearTimeout(solo.timer);
  const song = music.queue.shift() ?? null;
  music = { ...music, now: song && { ...song, at: Date.now() + 1500 }, skew: 0 };
  if (music.now) solo.timer = window.setTimeout(soloNext, 1500 + (trackById(music.now.track)?.len ?? 0) * 1000);
  applyMusic();
};
const queueSong = (track: string) => {
  sound.start();
  if (mine() >= QUEUE_EACH || music.queue.length >= QUEUE_MAX) return;
  if (net.online) return net.queue(track);
  music.queue.push({ k: solo.next++, track, by: nameNow, byId: 0 });
  if (music.now) applyMusic();
  else soloNext();
};
const dropSong = (k: number) => {
  if (net.online) return net.drop(k);
  if (music.now?.k === k) soloNext();
  else {
    music.queue = music.queue.filter((s) => s.k !== k);
    applyMusic();
  }
};

const musicNow = $<HTMLElement>(".musicNow");
const musicQueue = $<HTMLElement>(".musicQueue");
const musicAdd = $<HTMLButtonElement>(".musicAdd");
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
const byWho = (s: { by: string; byId: number }) => (s.byId === myId() ? "you" : s.by);
for (const t of TRACKS) {
  const li = document.createElement("li");
  const b = el("button", "") as HTMLButtonElement;
  b.type = "button";
  b.dataset.track = t.id;
  b.append(el("span", "", t.name), el("span", "len", mmss(t.len)));
  b.addEventListener("click", () => queueSong(t.id));
  li.append(b);
  musicPick.append(li);
}
musicAdd.addEventListener("click", () => {
  musicPick.hidden = !musicPick.hidden;
  musicAdd.setAttribute("aria-expanded", String(!musicPick.hidden));
});
const paintBar = () => {
  const bar = musicNow.querySelector<HTMLElement>(".bar i");
  const len = music.now ? trackById(music.now.track)?.len ?? 1 : 1;
  if (bar) bar.style.width = `${Math.min(100, Math.max(0, ((player?.elapsed ?? 0) / len) * 100))}%`;
};
function paintMusic() {
  musicNow.replaceChildren();
  if (music.now) {
    const line = el("div", "line");
    line.append(el("span", "song", nameOf(music.now.track)));
    if (music.now.byId === myId()) line.append(dropButton(music.now.k, "skip"));
    const bar = el("div", "bar");
    bar.append(el("i", ""));
    musicNow.append(line, el("span", "by", `queued by ${byWho(music.now)}`), bar);
    paintBar();
  } else musicNow.append(el("span", "idle", "nothing playing"));
  musicQueue.replaceChildren(
    ...music.queue.map((s) => {
      const li = el("li", "");
      const what = el("span", "");
      what.append(nameOf(s.track), el("span", "by", ` · ${byWho(s)}`));
      li.append(what);
      if (s.byId === myId()) li.append(dropButton(s.k, "remove"));
      return li;
    }),
  );
  const full = mine() >= QUEUE_EACH || music.queue.length >= QUEUE_MAX;
  for (const b of musicPick.querySelectorAll<HTMLButtonElement>("button")) b.disabled = full;
  musicAdd.textContent = full ? (mine() >= QUEUE_EACH ? "two of yours are waiting" : "the queue is full") : "queue a song";
}
paintMusic();
if (import.meta.env.DEV) Object.assign(window, { sound, music: () => music, player: () => player });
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
    cafe?.setLook(look);
    net.look(look);
  },
  () => setEditing(false),
);
const setEditing = (on: boolean) => {
  editor.open(on);
  youBtn.setAttribute("aria-expanded", String(on));
  if (on) {
    mixer.dataset.open = "false";
    soundBtn.setAttribute("aria-expanded", "false");
  }
  cafe?.editLook(on ? (narrow.matches ? "bottom" : "side") : null);
};
youBtn.addEventListener("click", () => setEditing(wardrobe.dataset.open !== "true"));
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && wardrobe.dataset.open === "true") setEditing(false);
  else if (e.key === "Escape" && chat.isOpen) chat.open(false);
  // enter anywhere (not in a field) opens the chat and puts you in the input
  else if (e.key === "Enter" && url && !(e.target as HTMLElement).closest?.("input, button, textarea")) {
    e.preventDefault();
    chat.open(true);
  }
});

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
});
for (const row of mixer.querySelectorAll<HTMLElement>(".row")) {
  const c = row.dataset.channel as Channel;
  row.querySelector("button")!.addEventListener("click", (e) => {
    e.preventDefault();
    sound.set(c, { on: !sound.mix[c].on });
    paintMixer();
  });
  row.querySelector("input")!.addEventListener("input", (e) => {
    sound.set(c, { volume: Number((e.target as HTMLInputElement).value), on: true });
    paintMixer();
  });
}
paintMixer();

// hand focus back after a hud click so the canvas keeps the keyboard
document.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest(".tools, .mixer, .wardrobe") && !(e.target as HTMLElement).closest("input")) setTimeout(() => (document.activeElement as HTMLElement | null)?.blur?.(), 0);
});
