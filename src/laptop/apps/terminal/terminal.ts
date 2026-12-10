// the terminal window: a pretend shell (shell.ts). tab completes, up and
// down go through what you typed. nothing typed here runs anywhere.

import { createShell } from "./shell";
import { cleanFolders, type Folders } from "../../os/folders";
import { settings } from "../../os/settings";
import { THEMES, THEME_IDS, type ThemeId } from "../../os/themes";
import { el, type AppCtx } from "../ui";

const MAX_LINES = 400;

export function mountTerminal(body: HTMLElement, ctx: AppCtx) {
  body.classList.add("termApp");
  const folders = ctx.vault.collection<Folders>("pref", (r) => cleanFolders(r, ctx.apps().map((a) => a.id)));
  const sh = createShell({
    apps: ctx.apps(),
    get folders() {
      return folders.get("desktop-folders")?.folders ?? [];
    },
    open: (id) => ctx.open(id),
    theme: (name) => {
      if (!name) return THEMES.map((t) => (t.id === settings.value.theme ? `[${t.id}]` : t.id));
      if (!THEME_IDS.includes(name as ThemeId)) return `theme: no theme called ${name}`;
      settings.update({ theme: name as ThemeId });
      return `theme: ${name}`;
    },
    now: () => new Date(),
  } as Parameters<typeof createShell>[0]);

  const screen = el("div", "termScreen");
  screen.setAttribute("role", "log");
  screen.setAttribute("aria-live", "polite");
  const row = el("label", "termRow");
  const prompt = el("span", "termPrompt");
  const input = el("input", "termInput");
  input.setAttribute("aria-label", "command");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.maxLength = 400;
  row.append(prompt, input);
  body.append(screen, row);
  body.addEventListener("click", () => {
    if (!getSelection()?.toString()) input.focus();
  });

  const say = (text: string, cls = "") => {
    if (!text) return;
    const p = el("pre", `termLine ${cls}`);
    p.textContent = text;
    screen.append(p);
    while (screen.childElementCount > MAX_LINES) screen.firstElementChild?.remove();
    screen.scrollTop = screen.scrollHeight;
  };
  const paintPrompt = () => (prompt.textContent = `café:${sh.cwd}$ `);
  say("cafe-os 1.0. a pretend terminal: nothing here runs for real. type help.", "termMute");
  paintPrompt();

  let back = -1;
  input.addEventListener("keydown", (e) => {
    const past = sh.history();
    if (e.key === "Enter") {
      const line = input.value;
      input.value = "";
      back = -1;
      say(`${prompt.textContent}${line}`, "termEcho");
      const out = sh.run(line);
      if (out.clear) screen.replaceChildren();
      else say(out.text);
      paintPrompt();
    } else if (e.key === "ArrowUp" && past.length) {
      back = back < 0 ? past.length - 1 : Math.max(0, back - 1);
      input.value = past[back];
    } else if (e.key === "ArrowDown" && back >= 0) {
      back = back + 1 >= past.length ? -1 : back + 1;
      input.value = back < 0 ? "" : past[back];
    } else if (e.key === "Tab") {
      const options = sh.complete(input.value);
      if (options.length === 1) {
        const w = input.value.split(" ");
        w[w.length - 1] = options[0];
        input.value = w.join(" ") + " ";
      } else if (options.length > 1) say(options.join("  "), "termMute");
      else return;
    } else if (e.key === "l" && e.ctrlKey) screen.replaceChildren();
    else return;
    e.preventDefault();
  });
  return { take: () => input.focus() };
}
