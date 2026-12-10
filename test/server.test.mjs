import test from "node:test";
import assert from "node:assert/strict";
import { client, LOOK, seedAccount, sleep, startServer, tempDb, withStore } from "./helpers.mjs";

test("a guest's hello works as before", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  const w = await a.hello();
  assert.equal(typeof w.id, "number");
  assert.equal(w.you, null);
  assert.deepEqual(w.auth, { discord: false });
  a.close();
});

test("guests' specials and titles don't reach anyone else", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  await a.hello();
  const b = client(srv.url);
  await b.hello({ look: { ...LOOK, specials: ["suit"], title: "furniture" } });
  const join = await a.next("join");
  assert.equal(join.look.specials, undefined);
  assert.equal(join.look.title, undefined);
  b.send({ t: "look", look: { ...LOOK, specials: ["blindfold"], title: "local" } });
  // a look change that only touches unverifiable bits shows nothing new
  b.send({ t: "look", look: { ...LOOK, face: "smile", specials: ["blindfold"] } });
  const look = await a.next("look");
  assert.equal(look.look.face, "smile");
  assert.equal(look.look.specials, undefined);
  // and a late arrival's list of peers is clean too
  const c = client(srv.url);
  const w = await c.hello();
  for (const p of w.peers) assert.equal(p.look.specials, undefined);
  a.close();
  b.close();
  c.close();
});

test("a signed-in hello: wallet, title, specials only if owned", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000001", { aura: 50, owned: ["cat-ears"] });
  const srv = await startServer(t, { DB_PATH: db });
  const watcher = client(srv.url);
  await watcher.hello();
  const me = client(srv.url);
  const w = await me.hello({ token: acct.token, look: { ...LOOK, specials: ["cat-ears", "suit"], title: "furniture" } });
  assert.equal(w.you.balance, 50);
  assert.deepEqual(w.you.owned, ["cat-ears"]);
  assert.equal(w.you.claimable, true);
  assert.equal(w.token, null);
  const join = await watcher.next("join");
  assert.deepEqual(join.look.specials, ["cat-ears"]);
  assert.equal(join.look.title, "new-face");
  watcher.close();
  me.close();
});

test("an unknown token is turned away gently and the client is told to forget it", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  const w = await a.hello({ token: "not-a-real-token-at-all-0000000000000" });
  assert.equal(w.you, null);
  assert.equal(w.signin, "forget");
  const b = client(srv.url);
  const w2 = await b.hello({ code: "made-up" });
  assert.equal(w2.you, null);
  assert.equal(w2.signin, "expired");
  a.close();
  b.close();
});

test("one connection per account: the older one is closed with 4001", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000002");
  const srv = await startServer(t, { DB_PATH: db });
  const watcher = client(srv.url);
  await watcher.hello();
  const first = client(srv.url);
  const w1 = await first.hello({ token: acct.token });
  const second = client(srv.url);
  await second.hello({ token: acct.token });
  await first.next("elsewhere");
  assert.equal(await first.closed, 4001);
  // the watcher sees the first one leave
  await watcher.next("leave", (m) => m.id === w1.id);
  watcher.close();
  second.close();
});

test("carry-over over the wire: capped and once", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000003");
  const srv = await startServer(t, { DB_PATH: db });
  const me = client(srv.url);
  await me.hello({ token: acct.token });
  me.send({ t: "claim", local: { balance: 1e9, owned: ["suit", "crown"], days: 999, minutes: 1e6 } });
  const c = await me.next("claimed");
  assert.equal(c.ok, true);
  assert.deepEqual(c.plan.owned, ["suit"]);
  assert.equal(c.plan.aura, 60);
  const w = await me.next("wallet");
  assert.equal(w.balance, 60);
  assert.equal(w.days, 5);
  me.send({ t: "claim", local: { balance: 1e9 } });
  const again = await me.next("claimed");
  assert.equal(again.ok, false);
  assert.equal((await me.next("wallet")).balance, 60);
  // a guest can't claim at all
  const g = client(srv.url);
  await g.hello();
  g.send({ t: "claim", local: { balance: 100 } });
  await sleep(150);
  assert.ok(!g.got.some((m) => m.t === "claimed" || m.t === "wallet"));
  me.close();
  g.close();
});

test("buying over the wire: refused unless real, and everyone sees it worn", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000004", { aura: 100 });
  const srv = await startServer(t, { DB_PATH: db });
  const watcher = client(srv.url);
  await watcher.hello();
  const me = client(srv.url);
  await me.hello({ token: acct.token, look: { ...LOOK, specials: ["cat-ears"] } });
  const join = await watcher.next("join");
  assert.equal(join.look.specials, undefined);
  me.send({ t: "buy", item: "crown" });
  assert.equal((await me.next("nope")).why, "unknown");
  me.send({ t: "buy", item: "suit" });
  assert.equal((await me.next("nope")).why, "short");
  me.send({ t: "buy", item: "cat-ears" });
  const w = await me.next("wallet", (m) => m.owned.includes("cat-ears"));
  assert.equal(w.balance, 40);
  // they were already wearing it: now it shows
  const look = await watcher.next("look");
  assert.deepEqual(look.look.specials, ["cat-ears"]);
  me.send({ t: "buy", item: "cat-ears" });
  assert.equal((await me.next("nope")).why, "owned");
  // a guest can't buy
  const g = client(srv.url);
  await g.hello();
  g.send({ t: "buy", item: "cat-ears" });
  assert.equal((await g.next("nope")).why, "guest");
  // nothing changed behind it
  assert.equal(await withStore(db, async (s) => (await s.wallet(acct.id)).balance), 40);
  watcher.close();
  me.close();
  g.close();
});

test("aura: seated and alive earns, standing doesn't, and it's kept", async (t) => {
  const db = tempDb(t);
  const sitter = await seedAccount(db, "1000005");
  const stander = await seedAccount(db, "1000006");
  const srv = await startServer(t, { DB_PATH: db, AURA_MINUTE_MS: "300" });
  const a = client(srv.url);
  await a.hello({ token: sitter.token });
  const b = client(srv.url);
  await b.hello({ token: stander.token });
  a.send({ t: "seat", seat: 0 });
  await a.next("seat");
  await sleep(1700);
  const wa = [...a.got].reverse().find((m) => m.t === "wallet");
  assert.ok(wa && wa.balance >= 3 && wa.balance <= 7, `sitter has ${wa?.balance}`);
  const wb = [...b.got].reverse().find((m) => m.t === "wallet");
  // the stander still counts time here, but no aura
  assert.ok(wb, "stander gets presence minutes");
  assert.equal(wb.balance, 0);
  assert.ok(wb.minutes >= 3);
  a.close();
  b.close();
  await srv.stop();
  await withStore(db, async (s) => {
    assert.ok((await s.wallet(sitter.id)).balance >= 3);
    assert.equal((await s.wallet(stander.id)).balance, 0);
  });
});

test("aura: two tabs on one account never earn twice", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000007");
  const srv = await startServer(t, { DB_PATH: db, AURA_MINUTE_MS: "300" });
  const a = client(srv.url);
  await a.hello({ token: acct.token });
  a.send({ t: "seat", seat: 0 });
  const b = client(srv.url);
  await b.hello({ token: acct.token });
  b.send({ t: "seat", seat: 1 });
  await sleep(1600);
  b.close();
  await srv.stop();
  const bal = await withStore(db, async (s) => (await s.wallet(acct.id)).balance);
  assert.ok(bal >= 3 && bal <= 7, `one account earned ${bal} in ~1.6 minutes`);
});

test("sign out and delete leave you a guest", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "1000008");
  const two = await seedAccount(db, "1000009");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token });
  a.send({ t: "signout" });
  await a.next("signedout");
  assert.equal(await a.closed, 4002);
  await withStore(db, async (s) => {
    assert.equal(await s.resolveSession(one.token), null);
    assert.ok(await s.account(one.id));
  });
  const b = client(srv.url);
  await b.hello({ token: two.token });
  // it has to be meant
  b.send({ t: "deleteaccount" });
  await sleep(150);
  assert.ok(await withStore(db, (s) => s.account(two.id)));
  b.send({ t: "deleteaccount", sure: true });
  await b.next("deleted");
  assert.equal(await b.closed, 4003);
  assert.equal(await withStore(db, (s) => s.account(two.id)), null);
  const c = client(srv.url);
  const w = await c.hello({ token: two.token });
  assert.equal(w.you, null);
  assert.equal(w.signin, "forget");
  c.close();
});

test("a returning token keeps this browser's look; the server keeps it after a restart", async (t) => {
  const db = tempDb(t);
  const acct = await seedAccount(db, "1000010", { aura: 20 });
  let srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: acct.token, look: { ...LOOK, face: "sleepy", drink: "latte" } });
  a.close();
  await a.closed;
  await sleep(100);
  await srv.stop();
  await withStore(db, async (s) => {
    const p = await s.profile(acct.id);
    assert.equal(p.look.face, "sleepy");
    // what's in your hand isn't kept
    assert.equal(p.look.drink, undefined);
    assert.equal(p.name, "test person");
  });
  srv = await startServer(t, { DB_PATH: db });
  const b = client(srv.url);
  const w = await b.hello({ token: acct.token, name: "renamed" });
  assert.equal(w.you.balance, 20);
  assert.equal(w.you.name, "renamed");
  b.close();
});

test("origins outside SITE_URL are refused", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t), SITE_URL: "https://cafe.example", PUBLIC_URL: "https://server.example" });
  const bad = client(srv.url, { origin: "https://evil.example" });
  await assert.rejects(bad.opened);
  const good = client(srv.url, { origin: "https://cafe.example" });
  await good.hello();
  // a non-browser client sends no origin; it gets the same limits as anyone
  const bare = client(srv.url);
  await bare.hello();
  good.close();
  bare.close();
});

test("sign-in redirects only to our own sites", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t), SITE_URL: "https://cafe.example", PUBLIC_URL: "https://server.example", DISCORD_CLIENT_ID: "x", DISCORD_CLIENT_SECRET: "y" });
  const bad = await fetch(`${srv.http}/auth/discord?to=${encodeURIComponent("https://evil.example")}`, { redirect: "manual" });
  assert.equal(bad.status, 400);
  const good = await fetch(`${srv.http}/auth/discord?to=${encodeURIComponent("https://cafe.example")}`, { redirect: "manual" });
  assert.equal(good.status, 302);
  assert.match(good.headers.get("location"), /^https:\/\/discord\.com\/oauth2\/authorize\?/);
  const w = await (async () => {
    const c = client(srv.url, { origin: "https://cafe.example" });
    const m = await c.hello();
    c.close();
    return m;
  })();
  assert.deepEqual(w.auth, { discord: true });
});
