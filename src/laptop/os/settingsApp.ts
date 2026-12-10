// the settings app: a list of categories down the side, plain rows on the
// right. it gathers what's spread about without taking the café's own quick
// controls away (sound, names and the account stay where they are too).

import { BG_FPS, FPS, FULL_FPS, MOTION, SHORTCUTS, TEXT, settings, type Settings } from "./settings";
import { THEMES } from "./themes";
import type { Vault } from "./vault";
import { careful, download } from "../apps/ui";

type Ctx = {
  // the account tab in the look panel ("you")
  openAccount: () => void;
  signedIn: () => boolean;
  vault: Vault;
};

type Cat = "appearance" | "desktop" | "graphics" | "accessibility" | "controls" | "account";
const CATS: { id: Cat; name: string }[] = [
  { id: "appearance", name: "appearance" },
  { id: "desktop", name: "desktop" },
  { id: "graphics", name: "graphics" },
  { id: "accessibility", name: "accessibility" },
  { id: "controls", name: "controls" },
  { id: "account", name: "account" },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export function mountSettings(body: HTMLElement, ctx: Ctx) {
  body.classList.add("setApp");
  const side = el("nav", "setSide");
  const pane = el("div", "setPane");
  body.append(side, pane);
  let cat: Cat = "appearance";

  // a row of choices; the chosen one is pressed
  const choice = <K extends keyof Settings>(label: string, key: K, options: readonly { v: Settings[K]; name: string; note?: string }[], aside?: string) => {
    const row = el("div", "setRow");
    row.append(el("span", "setLabel", label));
    const opts = el("div", "setOpts");
    for (const o of options) {
      const b = el("button", "setOpt", o.name);
      b.type = "button";
      b.setAttribute("aria-pressed", String(settings.value[key] === o.v));
      if (o.note) b.title = o.note;
      b.addEventListener("click", () => {
        settings.update({ [key]: o.v } as Partial<Settings>);
        paint();
      });
      opts.append(b);
    }
    row.append(opts);
    if (aside) row.append(el("p", "setAside", aside));
    return row;
  };
  const toggle = (label: string, key: "sounds" | "restore" | "openFull" | "lowPower", aside?: string) =>
    choice(label, key, [
      { v: false, name: "off" },
      { v: true, name: "on" },
    ], aside);
  const fps = (v: string) => (v === "max" ? "as fast as the screen" : v === "same" ? "as when focused" : `${v} a second`);

  const sections: Record<Cat, () => HTMLElement[]> = {
    appearance: () => [
      choice("theme", "theme", THEMES.map((t) => ({ v: t.id, name: t.name, note: t.note })), THEMES.find((t) => t.id === settings.value.theme)?.note),
      choice("text size", "textSize", TEXT.map((v) => ({ v, name: v })), "for the laptop and the café's words"),
      el("p", "setAside", "wallpaper, lid colour, sticker and highlight are in the look app."),
    ],
    desktop: () => [
      toggle("system sounds", "sounds", "a soft tick when windows open and close, a chime when the lid comes up"),
      toggle("reopen windows", "restore", "the laptop opens with the windows you left open"),
      toggle("open fullscreen", "openFull", "the laptop's screen fills the page when you open it"),
    ],
    graphics: () => [
      choice("frame rate", "fps", FPS.map((v) => ({ v, name: fps(v) })), "while the café's window is in front"),
      choice("in the background", "bgFps", BG_FPS.map((v) => ({ v, name: fps(v) })), "while you work in another window (hidden tabs don't draw at all)"),
      choice("behind a fullscreen laptop", "fullFps", FULL_FPS.map((v) => ({ v, name: fps(v) }))),
      toggle("low power", "lowPower", "30 a second at most, 2 in the background, 5 behind a fullscreen laptop. sound and the timers carry on"),
    ],
    accessibility: () => [
      choice("motion", "motion", MOTION.map((v) => ({ v, name: v === "system" ? "as the system says" : v === "reduce" ? "less" : "all" })), "less: the lid and windows appear without moving"),
      choice("text size", "textSize", TEXT.map((v) => ({ v, name: v }))),
    ],
    controls: () => {
      const list = el("dl", "setKeys");
      for (const [k, what] of SHORTCUTS) list.append(el("dt", "", k), el("dd", "", what));
      return [list, el("p", "setAside", "shortcuts work while the laptop is open and you're not typing.")];
    },
    account: () => {
      const go = el("button", "setOpt", "open the account tab");
      go.type = "button";
      go.addEventListener("click", ctx.openAccount);
      const v = ctx.vault;
      const done = el("p", "setAside");
      const exp = el("button", "setOpt", "export everything (.json)");
      exp.type = "button";
      exp.addEventListener("click", () => {
        const data = { from: "sukepuyagi laptop", at: new Date().toISOString(), ...v.exportAll() };
        download(`laptop-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), "application/json");
      });
      const wipe = careful(
        "delete everything",
        () => {
          done.textContent = v.forgetAll() ? "gone: notes, tasks, journal, calendar and the calculator's history." : "the café's server can't be reached right now, so nothing was deleted. try again when it's back.";
        },
        "setOpt setDanger",
      );
      return [
        el("p", "", v.signedIn ? "signed in. your look, name and aura, and the laptop's notes, tasks, journal, calendar and calculator, are kept with your account on the café's server. only you can get them back." : "you're a guest. the laptop's notes, tasks, journal and calendar are kept in this browser only. sign in to keep them with an account; they'll move across."),
        el("p", "setAside", "settings and the desktop's layout stay in this browser either way. signing out removes the account's copy from this browser."),
        go,
        el("h3", "setHead", "your things"),
        el("div", "setOpts"),
        done,
      ].map((e) => {
        if (e.classList.contains("setOpts")) e.append(exp, wipe);
        return e;
      });
    },
  };

  const paint = () => {
    side.replaceChildren(
      ...CATS.map((c) => {
        const b = el("button", "setCat", c.name);
        b.type = "button";
        b.setAttribute("aria-pressed", String(c.id === cat));
        b.addEventListener("click", () => {
          cat = c.id;
          paint();
        });
        return b;
      }),
    );
    pane.replaceChildren(el("h3", "setHead", cat), ...sections[cat]());
  };
  paint();
  return { paint };
}
