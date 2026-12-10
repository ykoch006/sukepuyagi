import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";
import { cleanItem, cleanPut, cleanSince, KINDS, PER_KIND, PUT_MAX } from "../server/vault.mjs";
import { client, seedAccount, sleep, startServer, tempDb, withStore } from "./helpers.mjs";

const note = (id, text = "hello") => ({ k: "note", id, b: { title: "t", text } });

// ── the checks ──
test("items: only known kinds, good ids, plain objects, within size", () => {
  assert.deepEqual(cleanItem(note("abc123")), { kind: "note", id: "abc123", body: '{"title":"t","text":"hello"}', size: 28 });
  assert.equal(cleanItem({ k: "secret", id: "abc123", b: {} }), null);
  assert.equal(cleanItem({ k: "__proto__", id: "abc123", b: {} }), null);
  assert.equal(cleanItem({ k: "note", id: "../etc", b: {} }), null);
  assert.equal(cleanItem({ k: "note", id: "ABC123", b: {} }), null);
  assert.equal(cleanItem({ k: "note", id: "abc", b: {} }), null);
  assert.equal(cleanItem({ k: "note", id: "abc123", b: [1] }), null);
  assert.equal(cleanItem({ k: "note", id: "abc123", b: "text" }), null);
  assert.deepEqual(cleanItem({ k: "note", id: "abc123", b: null }), { kind: "note", id: "abc123", body: null, size: 0 });
  assert.equal(cleanItem({ k: "task", id: "abc123", b: { t: "x".repeat(KINDS.task) } }).tooBig, true);
});

test("puts: a list, not too long, no repeats, all good or none", () => {
  assert.equal(cleanPut([]).why, "bad");
  assert.equal(cleanPut("x").why, "bad");
  assert.equal(cleanPut(Array.from({ length: PUT_MAX + 1 }, (_, i) => note(`note-${i}xx`))).why, "bad");
  assert.equal(cleanPut([note("abc123"), note("abc123")]).why, "bad");
  assert.equal(cleanPut([note("abc123"), { k: "x" }]).why, "bad");
  assert.equal(cleanPut([note("abc123"), { k: "task", id: "abc124", b: { t: "x".repeat(3000) } }]).why, "big");
  assert.equal(cleanPut([note("abc123"), note("abc124")]).items.length, 2);
  assert.equal(cleanSince(-1), 0);
  assert.equal(cleanSince("5"), 0);
  assert.equal(cleanSince(7), 7);
});

// ── the store ──
async function twoAccounts() {
  const s = await openStore(":memory:");
  const a = (await s.accountForDiscord("2000001")).id;
  const b = (await s.accountForDiscord("2000002")).id;
  return { s, a, b };
}
const put = (s, acct, items) => s.putItems(acct, cleanPut(items).items);

test("store: revisions go up, pulls give what changed since, deletes travel", async () => {
  const { s, a } = await twoAccounts();
  const r1 = await put(s, a, [note("aaa111"), note("bbb222")]);
  assert.deepEqual(r1, { ok: true, revs: [1, 2], rev: 2 });
  const all = await s.pullItems(a, 0);
  assert.equal(all.items.length, 2);
  assert.equal(all.rev, 2);
  assert.equal(all.more, false);
  assert.deepEqual(all.items[0].b, { title: "t", text: "hello" });
  // a change and a delete
  await put(s, a, [note("aaa111", "changed")]);
  await put(s, a, [{ k: "note", id: "bbb222", b: null }]);
  const since = await s.pullItems(a, 2);
  assert.deepEqual(
    since.items.map((i) => [i.id, i.b?.text ?? null, i.r]),
    [
      ["aaa111", "changed", 3],
      ["bbb222", null, 4],
    ],
  );
  assert.deepEqual(await s.pullItems(a, 4), { items: [], rev: 4, more: false });
  s.close();
});

test("store: one account never sees another's things", async () => {
  const { s, a, b } = await twoAccounts();
  await put(s, a, [note("aaa111", "a's secret")]);
  // b writes the same id: it's b's own item, a's is untouched
  await put(s, b, [note("aaa111", "b's")]);
  assert.equal((await s.pullItems(a, 0)).items[0].b.text, "a's secret");
  assert.equal((await s.pullItems(b, 0)).items[0].b.text, "b's");
  assert.equal((await s.pullItems(b, 0)).items.length, 1);
  await s.forgetItems(b);
  assert.equal((await s.pullItems(b, 0)).items.length, 0);
  assert.equal((await s.pullItems(a, 0)).items.length, 1);
  s.close();
});

test("store: room per account, and pulls come in pages", async () => {
  const { s, a } = await twoAccounts();
  // fill close to the total with big notes
  const big = "x".repeat(KINDS.note - 40);
  let ok = 0;
  let full = false;
  for (let i = 0; i < 80 && !full; i++) {
    const r = await put(s, a, [note(`big-${String(i).padStart(3, "0")}`, big)]);
    if (r.ok) ok++;
    else {
      assert.equal(r.why, "full");
      full = true;
    }
  }
  assert.ok(full, "the account filled up");
  assert.ok(ok > 50 && ok < 70, `kept ${ok}`);
  // overwriting one with something smaller still works when full
  assert.equal((await put(s, a, [note("big-000", "small")])).ok, true);
  // pages
  const first = await s.pullItems(a, 0, 100_000);
  assert.equal(first.more, true);
  assert.ok(first.items.length < ok);
  let since = first.rev;
  let n = first.items.length;
  for (;;) {
    const p = await s.pullItems(a, since, 100_000);
    n += p.items.length;
    since = p.rev;
    if (!p.more) break;
  }
  assert.equal(n, ok);
  s.close();
});

test("store: a cap on how many of one kind", async () => {
  const { s, a } = await twoAccounts();
  const items = (from) => Array.from({ length: PUT_MAX }, (_, i) => ({ k: "task", id: `task-${from + i}`, b: { t: "x" } }));
  for (let i = 0; i < PER_KIND; i += PUT_MAX) assert.equal((await put(s, a, items(i))).ok, true);
  assert.deepEqual(await put(s, a, items(PER_KIND)), { ok: false, why: "full" });
  // deleting one makes room for another
  await put(s, a, [{ k: "task", id: "task-0", b: null }]);
  assert.equal((await put(s, a, [{ k: "task", id: "task-new1", b: { t: "y" } }])).ok, true);
  s.close();
});

test("store: deleting the account takes its things too", async () => {
  const { s, a } = await twoAccounts();
  await put(s, a, [note("aaa111")]);
  await s.deleteAccount(a);
  assert.equal((await s.query("select count(*) as n from items")).at(0).n, 0);
  assert.equal((await s.query("select count(*) as n from item_revs")).at(0).n, 0);
  s.close();
});

// ── over the socket ──
test("server: guests can't keep anything; an account gets only its own back", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "3000001");
  const two = await seedAccount(db, "3000002");
  const srv = await startServer(t, { DB_PATH: db });

  const guest = client(srv.url);
  await guest.hello();
  guest.send({ t: "put", q: 1, items: [note("aaa111")] });
  assert.equal((await guest.next("vaultno")).why, "guest");
  guest.send({ t: "pull", q: 2, since: 0 });
  assert.equal((await guest.next("vaultno")).why, "guest");

  const a = client(srv.url);
  const wa = await a.hello({ token: one.token });
  assert.match(wa.you.key, /^[0-9a-f]{16}$/);
  // an account or owner in the message is ignored: it's the connection's account
  a.send({ t: "put", q: 3, account: two.id, owner: two.id, items: [note("aaa111", "mine")] });
  const ok = await a.next("putok");
  assert.deepEqual([ok.q, ok.revs, ok.rev], [3, [1], 1]);

  const b = client(srv.url);
  const wb = await b.hello({ token: two.token });
  assert.notEqual(wb.you.key, wa.you.key);
  b.send({ t: "pull", q: 4, since: 0, account: one.id });
  const got = await b.next("items");
  assert.deepEqual(got.items, []);

  a.send({ t: "pull", q: 5, since: 0 });
  const mine = await a.next("items");
  assert.equal(mine.items[0].b.text, "mine");
  guest.close();
  a.close();
  b.close();
});

test("server: big messages only for puts; bad and too-big puts turned down", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "3000003");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token });
  // a full-size note fits in one put
  a.send({ t: "put", q: 1, items: [note("big111", "x".repeat(KINDS.note - 40))] });
  assert.equal((await a.next("putok")).q, 1);
  a.send({ t: "put", q: 2, items: [note("big112", "x".repeat(KINDS.note + 10))] });
  assert.equal((await a.next("vaultno")).why, "big");
  a.send({ t: "put", q: 3, items: [{ k: "nope", id: "abc123", b: {} }] });
  assert.equal((await a.next("vaultno")).why, "bad");
  // anything else that big closes the connection, as before
  a.send({ t: "say", text: "x".repeat(5000) });
  assert.equal(await a.closed, 1009);
});

test("server: puts are rate limited, then recover", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "3000004");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token });
  for (let i = 0; i < 30; i++) a.send({ t: "put", q: i + 1, items: [note(`note-${i}xx`)] });
  const no = await a.next("vaultno", (m) => m.why === "slow");
  assert.ok(no.q > 15, `slowed at ${no.q}`);
  await sleep(1300);
  a.send({ t: "put", q: 99, items: [note("later1")] });
  assert.equal((await a.next("putok", (m) => m.q === 99)).q, 99);
  // the connection is still open
  assert.equal(a.ws.readyState, 1);
  a.close();
});

test("server: forget clears everything; deleting the account does too", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "3000005");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token });
  a.send({ t: "put", q: 1, items: [note("aaa111")] });
  await a.next("putok");
  a.send({ t: "forget" });
  a.send({ t: "forget", sure: true });
  await a.next("forgot");
  a.send({ t: "pull", q: 2, since: 0 });
  assert.deepEqual((await a.next("items")).items, []);
  a.send({ t: "put", q: 3, items: [note("bbb222")] });
  await a.next("putok");
  a.send({ t: "deleteaccount", sure: true });
  await a.next("deleted");
  a.close();
  await srv.stop();
  await withStore(db, async (s) => assert.equal((await s.query("select count(*) as n from items")).at(0).n, 0));
});
