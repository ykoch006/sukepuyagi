import type { Line, Scope } from "./net";

// talking in the café: a small panel (recent lines plus an input) and a speech
// bubble over whoever spoke. room lines reach everyone; table lines only the
// people at your table, and the server decides who that is.

const LOG_MAX = 60;
// a bubble stays up long enough to read: a base time plus a little per character
const BUBBLE_BASE = 4000;
const BUBBLE_PER_CHAR = 60;
const BUBBLE_MAX = 10000;
// how many lines one person can have up at once; older ones go first
const STACK_MAX = 3;

type Pos = { x: number; y: number } | null;
export type ChatOptions = {
  panel: HTMLElement;
  button: HTMLButtonElement;
  bubbles: HTMLElement;
  // just above a head on screen (null id: you)
  headAt: (id: number | null) => Pos;
  send: (text: string, scope: Scope) => void;
  // whether you have a seat, so table talk is possible
  seated: () => boolean;
  online: () => boolean;
};

export function createChat(o: ChatOptions) {
  o.panel.innerHTML =
    `<div class="chatHead"><span>chat</span><button type="button" data-act="close">close</button></div>` +
    `<div class="chatLog" role="log" aria-live="polite"></div>` +
    `<form class="chatSay" autocomplete="off"><button type="button" data-act="scope" title="who hears you">room</button>` +
    `<input type="text" maxlength="200" enterkeyhint="send" aria-label="say something" /></form>`;
  const log = o.panel.querySelector<HTMLElement>(".chatLog")!;
  const form = o.panel.querySelector<HTMLFormElement>(".chatSay")!;
  const input = form.querySelector("input")!;
  const scopeBtn = form.querySelector<HTMLButtonElement>('[data-act="scope"]')!;
  let scope: Scope = "room";
  let unread = 0;

  const isOpen = () => o.panel.dataset.open === "true";
  const paintButton = () => {
    o.button.textContent = unread && !isOpen() ? `chat · ${unread}` : "chat";
    o.button.setAttribute("aria-expanded", String(isOpen()));
  };
  const paintInput = () => {
    if (scope === "table" && !o.seated()) scope = "room";
    scopeBtn.textContent = scope;
    scopeBtn.dataset.scope = scope;
    input.disabled = !o.online();
    input.placeholder = !o.online() ? "nobody to talk to right now" : scope === "table" ? "say something to your table" : "say something to the room";
  };

  const open = (on: boolean, focus = on) => {
    o.panel.dataset.open = String(on);
    if (on) unread = 0;
    paintButton();
    paintInput();
    if (on) log.scrollTop = log.scrollHeight;
    if (focus) input.focus();
    else if (!on) input.blur();
  };

  const append = (el: HTMLElement) => {
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.append(el);
    while (log.childElementCount > LOG_MAX) log.firstElementChild!.remove();
    if (stick) log.scrollTop = log.scrollHeight;
  };

  // ── bubbles ──
  // one stack per speaker over their head: newest at the bottom, each line
  // leaving on its own timer
  type Said = { el: HTMLElement; until: number };
  const bubbles = new Map<number | null, { el: HTMLElement; lines: Said[] }>();
  let raf = 0;
  const place = () => {
    raf = 0;
    const now = performance.now();
    for (const [id, b] of bubbles) {
      b.lines = b.lines.filter((l) => {
        if (now <= l.until) return true;
        l.el.remove();
        return false;
      });
      if (!b.lines.length) {
        b.el.remove();
        bubbles.delete(id);
        continue;
      }
      for (const l of b.lines) l.el.dataset.fading = String(l.until - now < 600);
      const at = o.headAt(id);
      b.el.hidden = !at;
      if (at) b.el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -100%)`;
    }
    if (bubbles.size) raf = requestAnimationFrame(place);
  };
  const bubble = (id: number | null, line: Line) => {
    let b = bubbles.get(id);
    if (!b) {
      b = { el: document.createElement("div"), lines: [] };
      b.el.className = "bubble";
      o.bubbles.append(b.el);
      bubbles.set(id, b);
    }
    const el = document.createElement("p");
    el.className = "said";
    el.dataset.scope = line.scope;
    el.textContent = line.text;
    b.el.append(el);
    b.lines.push({ el, until: performance.now() + Math.min(BUBBLE_MAX, BUBBLE_BASE + line.text.length * BUBBLE_PER_CHAR) });
    while (b.lines.length > STACK_MAX) b.lines.shift()!.el.remove();
    if (!raf) raf = requestAnimationFrame(place);
  };
  const dropBubble = (id: number | null) => {
    bubbles.get(id)?.el.remove();
    bubbles.delete(id);
  };

  // ── input ──
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return open(false);
    o.send(text, scope);
    input.value = "";
  });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") open(false);
  });
  scopeBtn.addEventListener("click", () => {
    scope = scope === "room" && o.seated() ? "table" : "room";
    paintInput();
    input.focus();
  });
  o.panel.querySelector('[data-act="close"]')!.addEventListener("click", () => open(false));
  o.button.addEventListener("click", () => open(!isOpen()));
  paintButton();
  paintInput();

  return {
    open,
    get isOpen() {
      return isOpen();
    },
    // a line someone said; mine: whether it was you (bubble over you). live is
    // false for history replayed on arrival: no bubble, not counted as unread
    add(line: Line, mine: boolean, live = true) {
      const p = document.createElement("p");
      p.dataset.scope = line.scope;
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = line.scope === "table" ? `${line.name} · table` : line.name;
      p.append(who, document.createTextNode(" " + line.text));
      if (mine) p.dataset.mine = "true";
      append(p);
      if (live) bubble(mine ? null : line.id, line);
      if (!isOpen() && !mine && live) {
        unread++;
        paintButton();
      }
    },
    // a quiet line from the café itself: arrivals, slow down, offline
    note(text: string) {
      const p = document.createElement("p");
      p.className = "note";
      p.textContent = text;
      append(p);
    },
    clear() {
      log.textContent = "";
    },
    dropBubble,
    // seat or connection changed: table talk and the input may have changed
    refresh: paintInput,
  };
}
