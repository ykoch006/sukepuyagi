// signing in, for keeping your look, name and aura on the café's server.
// guests carry on as ever, with everything kept in this browser.
//
// the flow: "sign in with discord" goes to the server, which goes to discord,
// which comes back to the server, which sends you back here with a one-time
// code in the address (#signin=…). that code is taken out of the address at
// once and traded over the socket for a session token, kept here.

import { PRICES } from "./cafe/aura";
import type { SpecialId } from "./cafe/character";

const TOKEN = "sukepuyagi.session";
// the account this browser's local progress went to, so it's only offered once
const CARRIED = "sukepuyagi.carried";

export type Wallet = { balance: number; owned: SpecialId[]; title: string; minutes: number; days: number };
// you, as the server knows you, when signed in
// key: names this account's copy of the laptop's things in this browser
export type You = Wallet & { name: string; look: object | null; claimable: boolean; key?: string };

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN);
  } catch {
    return null;
  }
}
export function saveToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN, token);
    else localStorage.removeItem(TOKEN);
  } catch {}
}

// a sign-in just finished: the code (or what went wrong), taken out of the address
export function takeSignIn(): { code: string | null; error: string | null } {
  const m = /^#signin(-error)?=([\w-]{1,100})$/.exec(location.hash);
  if (!m) return { code: null, error: null };
  history.replaceState(null, "", location.pathname + location.search);
  return m[1] ? { code: null, error: m[2] } : { code: m[2], error: null };
}

// where "sign in with discord" goes: the café server, which knows the way
export function signInUrl(ws: string | null) {
  if (!ws) return null;
  const http = ws.replace(/^ws/, "http").replace(/\/ws$/, "");
  return `${http}/auth/discord?to=${encodeURIComponent(location.origin)}`;
}

export function carried(): string | null {
  try {
    return localStorage.getItem(CARRIED);
  } catch {
    return null;
  }
}
export function markCarried() {
  try {
    localStorage.setItem(CARRIED, String(Date.now()));
  } catch {}
}

// this browser's local progress, offered once to a new account (the server
// caps what it takes; see docs/REGULARS.md)
export function localProgress() {
  const read = (k: string) => {
    try {
      return JSON.parse(localStorage.getItem(k) ?? "null");
    } catch {
      return null;
    }
  };
  const aura = read("sukepuyagi.aura");
  const visits = read("sukepuyagi.visits");
  return {
    balance: Math.max(0, Number(aura?.balance) || 0),
    owned: Array.isArray(aura?.owned) ? aura.owned.filter((id: string) => id in PRICES) : [],
    days: Math.max(0, Number(visits?.days) || 0),
    minutes: Math.max(0, Number(visits?.minutes) || 0),
  };
}

export type AccountPane = ReturnType<typeof createAccountPane>;

type PaneOptions = {
  // null when there's no server to sign in with (a solo build)
  url: string | null;
  signOut: (everywhere: boolean) => void;
  remove: () => void;
};

// the "account" tab of the look panel: plain lines, a couple of buttons
export function createAccountPane({ url, signOut, remove }: PaneOptions) {
  const pane = document.createElement("div");
  pane.className = "wAccount";
  let you: You | null = null;
  let can = false;
  let online = false;
  let note = "";
  let confirming = false;

  const p = (text: string, cls = "") => {
    const e = document.createElement("p");
    if (cls) e.className = cls;
    e.textContent = text;
    return e;
  };
  const b = (text: string, onClick: () => void, cls = "") => {
    const e = document.createElement("button");
    e.type = "button";
    e.textContent = text;
    if (cls) e.className = cls;
    e.addEventListener("click", onClick);
    return e;
  };

  const paint = () => {
    pane.replaceChildren();
    if (you) {
      pane.append(p("signed in with discord."), p("your look, name and aura are kept on the café's server, so they follow you to any browser.", "wAside"));
      const row = document.createElement("div");
      row.className = "wActs";
      if (confirming) {
        pane.append(p("this removes your account, your aura and everything you've bought, for good. this browser keeps its own look.", "wWarn"));
        row.append(
          b("delete it", () => {
            confirming = false;
            remove();
          }, "wDanger"),
          b("keep it", () => {
            confirming = false;
            paint();
          }),
        );
      } else
        row.append(
          b("sign out", () => signOut(false)),
          b("sign out everywhere", () => signOut(true)),
          b("delete account…", () => {
            confirming = true;
            paint();
          }),
        );
      pane.append(row);
    } else {
      pane.append(p("you're a guest. your look, name and aura live in this browser only."));
      const link = signInUrl(url);
      if (link && can && online) {
        pane.append(p("sign in to keep them on the café's server. your look and name come with you, and up to 300 aura of what you've earned here.", "wAside"));
        const row = document.createElement("div");
        row.className = "wActs";
        row.append(b("sign in with discord", () => (location.href = link)));
        pane.append(row, p("only your discord id is kept: not your discord name, email or servers.", "wAside"));
      } else if (url && online) pane.append(p("signing in isn't set up on this café's server yet.", "wAside"));
      else if (url) pane.append(p("you can sign in once the café's server answers.", "wAside"));
    }
    if (note) pane.append(p(note, "wAside"));
  };
  paint();

  return {
    pane,
    set(next: { you?: You | null; can?: boolean; online?: boolean; note?: string }) {
      if (next.you !== undefined) you = next.you;
      if (next.can !== undefined) can = next.can;
      if (next.online !== undefined) online = next.online;
      if (next.note !== undefined) note = next.note;
      paint();
    },
  };
}
