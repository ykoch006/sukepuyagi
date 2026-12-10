// signing in with discord. the site and this server live on different origins
// and cross-site cookies are unreliable, so the session doesn't ride on a
// cookie: discord sends the browser back here, and this sends it on to the
// site with a one-time code in the fragment (#signin=…). the page trades that
// code for a session token over the socket.
//
// only the "identify" scope is asked for, and only the discord user id is
// kept. discord's own access token is thrown away as soon as it's been used.

import { randomBytes, timingSafeEqual } from "node:crypto";

const STATE_TTL = 10 * 60 * 1000;
const CODE_TTL = 2 * 60 * 1000;
const MAX_PENDING = 2000;
const DISCORD = "https://discord.com";

// the origin of a url, or null if it isn't a plain http(s) one
export const originOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
};

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

const cookie = (req, name) => {
  for (const part of String(req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
};

/**
 * @param {{
 *   clientId?: string, clientSecret?: string,
 *   publicUrl?: string,             // where this server is reached from outside, for discord's redirect
 *   sites: (origin: string) => boolean, // may we send people back to this origin?
 *   store: { accountForDiscord: (id: string) => Promise<{ id: string, fresh: boolean }> },
 *   fetch?: typeof fetch,
 *   now?: () => number,
 * }} opts
 */
export function createAuth({ clientId, clientSecret, publicUrl, sites, store, fetch: get = fetch, now = Date.now }) {
  const enabled = !!(clientId && clientSecret && publicUrl);
  /** @type {Map<string, {to: string, at: number}>} */
  const states = new Map();
  /** @type {Map<string, {account: string, fresh: boolean, at: number}>} */
  const codes = new Map();
  const base = String(publicUrl ?? "").replace(/\/+$/, "");
  const redirectUri = `${base}/auth/discord/callback`;
  const secure = base.startsWith("https:");

  const cap = (map) => {
    while (map.size > MAX_PENDING) map.delete(map.keys().next().value);
  };
  const sweep = () => {
    const t = now();
    for (const [k, v] of states) if (t - v.at > STATE_TTL) states.delete(k);
    for (const [k, v] of codes) if (t - v.at > CODE_TTL) codes.delete(k);
  };

  const back = (res, to, frag) => {
    res.writeHead(302, {
      location: `${to}/#${frag}`,
      "set-cookie": `sk_state=; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    });
    res.end();
  };

  // GET /auth/discord?to=<site origin>
  function start(req, res, url) {
    const to = originOf(url.searchParams.get("to") ?? "");
    if (!to || !sites(to)) {
      res.writeHead(400, { "content-type": "text/plain" }).end("unknown site");
      return;
    }
    if (!enabled) return back(res, to, "signin-error=off");
    sweep();
    const state = randomBytes(24).toString("base64url");
    states.set(state, { to, at: now() });
    cap(states);
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, scope: "identify", redirect_uri: redirectUri, state, prompt: "consent" });
    res.writeHead(302, {
      location: `${DISCORD}/oauth2/authorize?${q}`,
      "set-cookie": `sk_state=${state}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=${STATE_TTL / 1000}${secure ? "; Secure" : ""}`,
      "cache-control": "no-store",
    });
    res.end();
  }

  // GET /auth/discord/callback?code&state (or ?error=access_denied)
  async function callback(req, res, url) {
    sweep();
    const state = url.searchParams.get("state") ?? "";
    const held = states.get(state);
    const jar = cookie(req, "sk_state");
    // the state has to be one we made, still fresh, and from this same browser
    if (!held || !jar || !same(jar, state)) {
      res.writeHead(400, { "content-type": "text/plain" }).end("that sign-in link has expired. go back to the café and try again.");
      return;
    }
    states.delete(state);
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.get("error")) return back(res, held.to, "signin-error=denied");
    try {
      const tok = await get(`${DISCORD}/api/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }),
      });
      if (!tok.ok) throw new Error(`token ${tok.status}`);
      const { access_token: access, token_type: type } = await tok.json();
      if (!access) throw new Error("no access token");
      const me = await get(`${DISCORD}/api/users/@me`, { headers: { authorization: `${type ?? "Bearer"} ${access}` } });
      if (!me.ok) throw new Error(`me ${me.status}`);
      const user = await me.json();
      if (typeof user?.id !== "string" || !/^\d{5,25}$/.test(user.id)) throw new Error("no user id");
      const acct = await store.accountForDiscord(user.id);
      const once = randomBytes(24).toString("base64url");
      codes.set(once, { account: acct.id, fresh: acct.fresh, at: now() });
      cap(codes);
      back(res, held.to, `signin=${once}`);
    } catch (err) {
      console.error("discord sign-in:", err.message);
      back(res, held.to, "signin-error=discord");
    }
  }

  return {
    enabled,
    // true if it was an /auth request (handled, one way or another)
    handle(req, res) {
      const url = new URL(req.url ?? "/", "http://x");
      if (req.method !== "GET") return false;
      if (url.pathname === "/auth/discord") {
        start(req, res, url);
        return true;
      }
      if (url.pathname === "/auth/discord/callback") {
        callback(req, res, url);
        return true;
      }
      return false;
    },
    // the account a one-time code stands for; it's spent either way
    redeem(code) {
      if (typeof code !== "string") return null;
      const c = codes.get(code);
      codes.delete(code);
      if (!c || now() - c.at > CODE_TTL) return null;
      return { account: c.account, fresh: c.fresh };
    },
    sweep,
    // for tests
    _pending: () => ({ states: states.size, codes: codes.size }),
  };
}
