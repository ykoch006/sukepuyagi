import test from "node:test";
import assert from "node:assert/strict";
import { createAuth } from "../server/auth.mjs";
import { openStore } from "../server/store.mjs";

const SITE = "https://cafe.example";

// a fake discord: hands out a token for "good-code" and says who that is
function fakeDiscord(userId = "987654321") {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).endsWith("/oauth2/token")) {
      const body = new URLSearchParams(String(init.body));
      if (body.get("code") !== "good-code" || body.get("client_secret") !== "shh") return new Response("no", { status: 400 });
      return Response.json({ access_token: "acc", token_type: "Bearer" });
    }
    if (String(url).endsWith("/users/@me")) {
      if (init.headers.authorization !== "Bearer acc") return new Response("no", { status: 401 });
      return Response.json({ id: userId, username: "someone", email: "never@asked.example" });
    }
    return new Response("?", { status: 404 });
  };
  return { fetch, calls };
}

async function setup(opts = {}) {
  let t = 1_000_000;
  const store = await openStore(":memory:");
  const discord = fakeDiscord();
  const auth = createAuth({
    clientId: "cid",
    clientSecret: "shh",
    publicUrl: "https://server.example",
    sites: (o) => o === SITE,
    store,
    fetch: discord.fetch,
    now: () => t,
    ...opts,
  });
  return { auth, store, discord, tick: (ms) => (t += ms) };
}

// drive one request through the handler and collect the response
async function hit(auth, path, cookie) {
  const req = { method: "GET", url: path, headers: cookie ? { cookie } : {} };
  let done;
  const finished = new Promise((r) => (done = r));
  const res = {
    status: 0,
    headers: {},
    body: "",
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = headers;
      return this;
    },
    end(body = "") {
      this.body = String(body);
      done();
      return this;
    },
  };
  assert.equal(auth.handle(req, res), true);
  await finished;
  return res;
}

const stateCookie = (res) => /sk_state=([^;]+)/.exec(res.headers["set-cookie"])?.[1];

test("start refuses sites that aren't ours", async () => {
  const { auth } = await setup();
  assert.equal((await hit(auth, "/auth/discord?to=https://evil.example")).status, 400);
  assert.equal((await hit(auth, "/auth/discord?to=javascript:alert(1)")).status, 400);
  assert.equal((await hit(auth, "/auth/discord")).status, 400);
});

test("start goes to discord asking only to identify, with a state in a cookie", async () => {
  const { auth } = await setup();
  const res = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.location);
  assert.equal(loc.origin, "https://discord.com");
  assert.equal(loc.searchParams.get("scope"), "identify");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://server.example/auth/discord/callback");
  assert.equal(loc.searchParams.get("state"), stateCookie(res));
  assert.match(res.headers["set-cookie"], /HttpOnly/);
  assert.match(res.headers["set-cookie"], /SameSite=Lax/);
  assert.match(res.headers["set-cookie"], /Secure/);
});

test("the whole round trip ends at the site with a one-time code", async () => {
  const { auth, store } = await setup();
  const start = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  const state = stateCookie(start);
  const back = await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, `sk_state=${state}`);
  assert.equal(back.status, 302);
  const m = /^https:\/\/cafe\.example\/#signin=([\w-]+)$/.exec(back.headers.location);
  assert.ok(m, back.headers.location);
  const r = auth.redeem(m[1]);
  assert.ok(r);
  assert.equal((await store.account(r.account)).id, r.account);
  // only once
  assert.equal(auth.redeem(m[1]), null);
  // nothing from discord but the id is kept
  assert.ok(!JSON.stringify(await store.query("select * from accounts")).includes("someone"));
  assert.ok(!JSON.stringify(await store.query("select * from profiles")).includes("never@asked"));
});

test("callback refuses a state that's unknown, reused, or not this browser's", async () => {
  const { auth } = await setup();
  assert.equal((await hit(auth, "/auth/discord/callback?code=good-code&state=made-up", "sk_state=made-up")).status, 400);
  const start = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  const state = stateCookie(start);
  // no cookie: someone else's browser finishing your sign-in (login csrf)
  assert.equal((await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`)).status, 400);
  assert.equal((await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, "sk_state=other")).status, 400);
  // the right one still works once…
  assert.equal((await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, `sk_state=${state}`)).status, 302);
  // …and not twice
  assert.equal((await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, `sk_state=${state}`)).status, 400);
});

test("callback refuses an expired state", async () => {
  const { auth, tick } = await setup();
  const start = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  const state = stateCookie(start);
  tick(11 * 60 * 1000);
  assert.equal((await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, `sk_state=${state}`)).status, 400);
});

test("a refused or failed discord step sends you back without a code", async () => {
  const { auth } = await setup();
  for (const q of ["error=access_denied", "code=bad-code"]) {
    const start = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
    const state = stateCookie(start);
    const back = await hit(auth, `/auth/discord/callback?${q}&state=${state}`, `sk_state=${state}`);
    assert.equal(back.status, 302);
    assert.match(back.headers.location, /#signin-error=/);
  }
});

test("login codes expire after two minutes", async () => {
  const { auth, tick } = await setup();
  const start = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  const state = stateCookie(start);
  const back = await hit(auth, `/auth/discord/callback?code=good-code&state=${state}`, `sk_state=${state}`);
  const code = /#signin=(.+)$/.exec(back.headers.location)[1];
  tick(2 * 60 * 1000 + 1);
  assert.equal(auth.redeem(code), null);
  assert.equal(auth.redeem(undefined), null);
});

test("without keys, sign-in says it's off and never calls discord", async () => {
  const { auth, discord } = await setup({ clientSecret: "" });
  assert.equal(auth.enabled, false);
  const res = await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  assert.match(res.headers.location, /#signin-error=off/);
  assert.equal(discord.calls.length, 0);
});

test("pending states are capped", async () => {
  const { auth } = await setup();
  for (let i = 0; i < 2100; i++) await hit(auth, `/auth/discord?to=${encodeURIComponent(SITE)}`);
  assert.ok(auth._pending().states <= 2000);
});
