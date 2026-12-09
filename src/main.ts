import { createCafe, type Status } from "./cafe/cafe";
import { Ambience, type Channel } from "./cafe/audio";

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
      viewBtn.textContent = s.view === "seat" ? "room view" : "seat view";
      viewBtn.hidden = s.phase !== "seated";
      showWhere();
    },
    (text) => {
      prompt.hidden = !text;
      prompt.textContent = text ?? "";
    },
    (seconds, dir) => sound.passBy(seconds, dir),
  );
} catch {
  $<HTMLElement>(".failed").hidden = false;
}

if (import.meta.env.DEV) Object.assign(window, { cafe });

viewBtn.addEventListener("click", () => cafe?.setView(cafe.view === "seat" ? "room" : "seat"));

// ── sound ──
// browsers need a gesture first; any click or key in the café starts it
const wake = () => sound.start();
window.addEventListener("pointerdown", wake);
window.addEventListener("keydown", wake);

soundBtn.addEventListener("click", () => {
  const open = mixer.dataset.open !== "true";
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
  if ((e.target as HTMLElement).closest(".tools, .mixer")) setTimeout(() => (document.activeElement as HTMLElement | null)?.blur?.(), 0);
});
