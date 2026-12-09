import { createCafe } from "./cafe/cafe";
import { Ambience } from "./cafe/audio";
import { createEditor } from "./editor";
import { loadLook } from "./cafe/wardrobe";
import { Aura } from "./cafe/aura";
import { createNet, serverUrl } from "./net";
import { createChat } from "./chat";
import { loadName, saveName } from "./names";
const $ = (sel) => document.querySelector(sel);
const canvas = $(".canvas");
const hint = $(".hint");
// phones and tablets: say tap and pinch instead of click and scroll
if (matchMedia("(pointer: coarse)").matches)
    hint.textContent = "tap a free seat to sit. drag to look around, pinch to zoom.";
const prompt = $(".prompt");
const where = $(".where");
const viewBtn = $('[data-action="view"]');
const soundBtn = $('[data-action="sound"]');
const mixer = $(".mixer");
const box = $(".box");
const masterBtn = $('[data-action="master"]');
const sound = new Ambience();
// ── status line: where you are and how long you've been sitting ──
let status = null;
let seatedAt = 0;
const showWhere = () => {
    if (!status)
        return;
    if (status.phase === "arriving")
        where.textContent = "at the door";
    else if (status.phase === "walking")
        where.textContent = `heading to the ${status.seat}`;
    else {
        const mins = Math.floor((performance.now() - seatedAt) / 60000);
        const time = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
        where.textContent = `${status.seat} · ${time}`;
    }
};
setInterval(showWhere, 15000);
// set once the chat exists; the café reports its first status while it's being built
let afterStatus = () => { };
let cafe = null;
try {
    cafe = createCafe(canvas, (s) => {
        if (s.phase === "seated" && status?.phase !== "seated") {
            seatedAt = performance.now();
            hint.dataset.hidden = "true";
        }
        status = s;
        afterStatus();
        viewBtn.textContent = s.view === "seat" ? "room view" : "seat view";
        viewBtn.hidden = s.phase !== "seated";
        showWhere();
    }, (text) => {
        prompt.hidden = !text;
        prompt.textContent = text ?? "";
    }, (seconds, dir) => sound.passBy(seconds, dir), (r) => {
        box.hidden = !r;
        if (!r)
            return;
        box.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
        box.style.width = `${Math.round(r.width)}px`;
        box.style.height = `${Math.round(r.height)}px`;
    });
}
catch {
    $(".failed").hidden = false;
}
if (import.meta.env.DEV) {
    Object.assign(window, { cafe });
    // the server groups seats into tables from shared/tables.json; it must match the room
    import("../shared/tables.json").then(({ default: tables }) => {
        const labels = cafe?.debug.room.seats.map((s) => s.label) ?? [];
        if (JSON.stringify(labels) !== JSON.stringify(tables))
            console.warn("shared/tables.json is out of date with the room's seats:", labels);
    });
}
// ── your look ──
const youBtn = $('[data-action="you"]');
const wardrobe = $(".wardrobe");
const narrow = matchMedia("(max-width: 560px)");
// aura builds up while you're seated, by real time, so a throttled background
// tab still counts. long gaps (a sleeping laptop) are capped.
const aura = new Aura();
let auraAt = performance.now();
setInterval(() => {
    const now = performance.now();
    const minutes = Math.min(2, (now - auraAt) / 60000);
    auraAt = now;
    if (status?.phase === "seated")
        aura.earn(minutes);
}, 5000);
if (import.meta.env.DEV)
    Object.assign(window, { aura });
// ── other people ──
// the server holds the room; until it answers (or if there isn't one) you're
// on your own in the café and can sit anywhere
const home = $(".home");
let lookNow = loadLook();
let nameNow = loadName();
// names of everyone here, for arrival lines
const names = new Map();
const showCount = () => {
    const n = net.online ? (cafe?.peerCount ?? 0) : null;
    home.textContent = n === null ? "sukepuyagi" : n === 0 ? "sukepuyagi · just you" : `sukepuyagi · ${n + 1} here`;
};
const url = serverUrl();
// solo build: no one to talk to, so no chat button
if (!url)
    $('[data-action="chat"]').hidden = true;
const net = createNet(url, () => lookNow, () => nameNow, {
    welcome: (_id, peers, history) => {
        cafe?.setPeers(peers);
        cafe?.setAsk((seat) => net.seat(seat));
        // keep the seat you took while on your own, if nobody else has it
        const mine = cafe?.yourSeat ?? null;
        if (mine !== null)
            net.seat(mine);
        names.clear();
        for (const p of peers)
            names.set(p.id, p.name);
        chat.clear();
        for (const line of history)
            chat.add(line, false, false);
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
        if (name)
            chat.note(`${name} left`);
        showCount();
    },
    look: (id, look) => cafe?.peerLook(id, look),
    name: (id, name) => {
        if (id === net.id)
            return;
        const was = names.get(id);
        names.set(id, name);
        if (was)
            chat.note(`${was} is now ${name}`);
    },
    seat: (id, seat) => {
        if (id === net.id) {
            if (seat !== null)
                cafe?.confirmSeat(seat);
        }
        else
            cafe?.peerSeat(id, seat);
    },
    said: (line) => chat.add(line, line.id === net.id),
    hush: () => chat.note("slow down a little"),
    deny: () => {
        prompt.hidden = false;
        prompt.textContent = "someone just took that seat";
    },
    offline: () => {
        cafe?.clearPeers();
        cafe?.setAsk(null);
        names.clear();
        chat.note("lost the connection. trying again…");
        chat.refresh();
        showCount();
    },
    full: () => chat.note("the café is full right now. trying again in a bit…"),
});
const chat = createChat({
    panel: $(".chat"),
    button: $('[data-action="chat"]'),
    bubbles: $(".bubbles"),
    headAt: (id) => cafe?.headAt(id) ?? null,
    send: (text, scope) => net.say(text, scope),
    seated: () => status?.phase === "seated",
    online: () => net.online,
});
afterStatus = chat.refresh;
if (import.meta.env.DEV)
    Object.assign(window, { net });
const editor = createEditor(wardrobe, loadLook(), aura, {
    get: () => nameNow,
    set: (name) => {
        nameNow = name;
        saveName(name);
        net.name(name);
    },
}, (look) => {
    lookNow = look;
    cafe?.setLook(look);
    net.look(look);
}, () => setEditing(false));
const setEditing = (on) => {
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
    if (e.key === "Escape" && wardrobe.dataset.open === "true")
        setEditing(false);
    else if (e.key === "Escape" && chat.isOpen)
        chat.open(false);
    // enter anywhere (not in a field) opens the chat and puts you in the input
    else if (e.key === "Enter" && url && !e.target.closest?.("input, button, textarea")) {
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
    if (open && wardrobe.dataset.open === "true")
        setEditing(false);
    mixer.dataset.open = String(open);
    soundBtn.setAttribute("aria-expanded", String(open));
});
const paintMixer = () => {
    mixer.dataset.master = String(sound.mix.master);
    masterBtn.textContent = sound.mix.master ? "on" : "off";
    for (const row of mixer.querySelectorAll(".row")) {
        const c = row.dataset.channel;
        row.dataset.on = String(sound.mix[c].on);
        row.querySelector("input").value = String(sound.mix[c].volume);
    }
};
masterBtn.addEventListener("click", () => {
    sound.setMaster(!sound.mix.master);
    paintMixer();
});
for (const row of mixer.querySelectorAll(".row")) {
    const c = row.dataset.channel;
    row.querySelector("button").addEventListener("click", (e) => {
        e.preventDefault();
        sound.set(c, { on: !sound.mix[c].on });
        paintMixer();
    });
    row.querySelector("input").addEventListener("input", (e) => {
        sound.set(c, { volume: Number(e.target.value), on: true });
        paintMixer();
    });
}
paintMixer();
// hand focus back after a hud click so the canvas keeps the keyboard
document.addEventListener("click", (e) => {
    if (e.target.closest(".tools, .mixer, .wardrobe") && !e.target.closest("input"))
        setTimeout(() => document.activeElement?.blur?.(), 0);
});
