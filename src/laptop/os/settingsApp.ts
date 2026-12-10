// the settings app: a list of categories down the side, plain rows on the
// right. it gathers what's spread about without taking the café's own quick
// controls away (sound, names and the account stay where they are too).

import { BG_FPS, FPS, FULL_FPS, MOTION, SHORTCUTS, TEXT, settings, type Settings } from "./settings";
import { THEMES } from "./themes";

type Ctx = {
  // the account tab in the look panel ("you")
  openAccount: () => void;
  signedIn: () => boolean;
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
      return [
        el("p", "", ctx.signedIn() ? "signed in. your look, name and aura are kept on the café's server." : "you're a guest. everything here is kept in this browser."),
        el("p", "setAside", "these settings and the desktop's layout stay in this browser either way."),
        go,
      ];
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
