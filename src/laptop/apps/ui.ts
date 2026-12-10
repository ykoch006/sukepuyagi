// little pieces the laptop's apps share: making elements, a delete button that
// asks twice, downloads, and the line that says where things are kept.

import type { Status, Vault } from "../os/vault";
import type { Pomodoro } from "../timer";

export type AppCtx = {
  vault: Vault;
  timer: Pomodoro;
  // bring another app forward (tasks → timer, calendar → tasks)
  // optionally at one of its things: a note's id, a journal day
  open: (id: string, arg?: string) => void;
  // the apps on the desktop, for things that list them (the terminal)
  apps: () => { id: string; title: string }[];
};

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
export const button = (cls: string, text: string, onClick: (e: MouseEvent) => void) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
};
type Attrs = { type?: string; placeholder?: string; maxLength?: number; required?: boolean; value?: string; checked?: boolean };
export const input = (cls: string, attrs: Attrs = {}): HTMLInputElement => Object.assign(el("input", cls), attrs);

// a button that turns into "sure?" for a few seconds before it does anything
export function careful(text: string, onYes: () => void, cls = "appBtn") {
  const b = button(cls, text, () => {
    if (b.dataset.sure === "true") {
      clearTimeout(t);
      b.dataset.sure = "false";
      b.textContent = text;
      onYes();
      return;
    }
    b.dataset.sure = "true";
    b.textContent = "sure?";
    t = window.setTimeout(() => {
      b.dataset.sure = "false";
      b.textContent = text;
    }, 3000);
  });
  let t = 0;
  return b;
}

export function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = el("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const fileName = (s: string) => (s.trim().replace(/[^\p{L}\p{N} _-]+/gu, "").replace(/\s+/g, "-").slice(0, 60) || "untitled").toLowerCase();

const STATUS: Record<Status, string> = {
  guest: "kept in this browser",
  saving: "saving…",
  saved: "kept with your account",
  offline: "kept here; it'll go to your account when the café's back",
  full: "there's no more room to keep things. delete some first",
  "too big": "one thing was too big to keep",
};
// a quiet line at the bottom of an app saying where its things are
export function statusLine(vault: Vault) {
  const p = el("p", "appStatus");
  const paint = () => {
    p.textContent = STATUS[vault.status];
    p.dataset.status = vault.status;
  };
  vault.onStatus(paint);
  paint();
  return p;
}

// a string from storage: trimmed to a size, or the fallback
export const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.slice(0, max) : fallback);

export const when = (at: number) => {
  const d = new Date(at);
  const same = new Date().toDateString() === d.toDateString();
  return same ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};
