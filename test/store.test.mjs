import test from "node:test";
import assert from "node:assert/strict";
import { hashToken, openStore } from "../server/store.mjs";

const DAY = 86400000;
const fresh = () => openStore(":memory:");
const count = async (s, table) => (await s.query(`select count(*) n from ${table}`))[0].n;

test("accounts: one per discord user, with an empty public profile", async () => {
  const s = await fresh();
  const a = await s.accountForDiscord("123456789");
  assert.equal(a.fresh, true);
  assert.equal((await s.accountForDiscord("123456789")).id, a.id);
  assert.equal((await s.accountForDiscord("123456789")).fresh, false);
  const p = await s.profile(a.id);
  assert.notEqual(p.publicId, "123456789");
  assert.equal(p.bio, "");
  assert.equal(p.activity, "");
  assert.deepEqual(p.interests, []);
  assert.equal(p.showTime, false);
});

test("sessions: only the hash is stored; expiry and sign-out", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("1111111");
  const t0 = 1_000_000;
  const token = await s.createSession(id, t0);
  const rows = await s.query("select token_hash from sessions");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, hashToken(token));
  assert.ok(!JSON.stringify(rows).includes(token));
  assert.equal(await s.resolveSession(token, t0 + 1000), id);
  assert.equal(await s.resolveSession("x".repeat(43), t0), null);
  assert.equal(await s.resolveSession(12345, t0), null);
  // a use after a day pushes expiry on; untouched for 60 days, it's gone
  assert.equal(await s.resolveSession(token, t0 + 2 * DAY), id);
  assert.equal(await s.resolveSession(token, t0 + 2 * DAY + 61 * DAY), null);
  assert.equal(await count(s, "sessions"), 0);
  const t2 = await s.createSession(id);
  const t3 = await s.createSession(id);
  await s.endSession(t2);
  assert.equal(await s.resolveSession(t2), null);
  assert.equal(await s.resolveSession(t3), id);
  await s.endAllSessions(id);
  assert.equal(await s.resolveSession(t3), null);
});

test("delete: everything about the account goes", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("2222222");
  const other = await s.accountForDiscord("2222223");
  await s.credit([{ id: other.id, aura: 5, minutes: 1 }]);
  const token = await s.createSession(id);
  await s.credit([{ id, aura: 100, minutes: 5 }]);
  await s.buy(id, "cat-ears");
  await s.deleteAccount(id);
  assert.equal(await s.account(id), null);
  assert.equal(await s.resolveSession(token), null);
  for (const t of ["profiles", "wallets", "prefs"]) assert.equal(await count(s, t), 1, t);
  for (const t of ["owned", "sessions", "ledger"]) assert.equal(await count(s, t), 0, t);
  // the other account is untouched
  assert.equal((await s.wallet(other.id)).balance, 5);
  // the same discord user can start again
  assert.equal((await s.accountForDiscord("2222222")).fresh, true);
});

test("buying: checked and atomic", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("3333333");
  assert.deepEqual(await s.buy(id, "crown"), { ok: false, why: "unknown" });
  assert.deepEqual(await s.buy(id, { toString: () => "suit" }), { ok: false, why: "unknown" });
  assert.deepEqual(await s.buy(id, "cat-ears"), { ok: false, why: "short" });
  await s.credit([{ id, aura: 70, minutes: 0 }]);
  assert.deepEqual(await s.buy(id, "cat-ears"), { ok: true });
  assert.deepEqual(await s.buy(id, "cat-ears"), { ok: false, why: "owned" });
  const w = await s.wallet(id);
  assert.equal(w.balance, 10);
  assert.equal(w.earned, 70);
  assert.deepEqual(w.owned, ["cat-ears"]);
  assert.deepEqual(await s.buy(id, "blindfold"), { ok: false, why: "short" });
  assert.equal((await s.wallet(id)).balance, 10);
});

test("buying: many at once can't spend the same aura twice", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("3333334");
  await s.credit([{ id, aura: 130, minutes: 0 }]);
  // 130 aura: cat-ears (60) and blindfold (120) can't both be had
  const results = await Promise.all([s.buy(id, "blindfold"), s.buy(id, "cat-ears"), s.buy(id, "cat-ears"), s.buy(id, "blindfold")]);
  const w = await s.wallet(id);
  assert.ok(w.balance >= 0);
  const spent = w.owned.reduce((n, i) => n + (i === "cat-ears" ? 60 : 120), 0);
  assert.equal(w.balance + spent, 130);
  assert.equal(results.filter((r) => r.ok).length, w.owned.length);
});

test("credit: minutes and days for titles", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("4444444");
  const d1 = Date.UTC(2026, 0, 1, 10);
  await s.credit([{ id, aura: 1, minutes: 1 }], d1);
  await s.credit([{ id, aura: 1, minutes: 1 }], d1 + 60000);
  assert.equal((await s.wallet(id)).days, 1);
  await s.credit([{ id, aura: 0, minutes: 44 }], d1 + DAY);
  const w = await s.wallet(id);
  assert.equal(w.days, 2);
  assert.equal(w.minutes, 46);
  assert.equal(w.balance, 2);
  assert.equal(w.title, "visitor");
});

test("claim: once per account, capped", async () => {
  const s = await fresh();
  const { id } = await s.accountForDiscord("5555555");
  const r = await s.claim(id, { balance: 5000, owned: ["cat-ears"], days: 40, minutes: 9000 });
  assert.equal(r.ok, true);
  const w = await s.wallet(id);
  assert.equal(w.balance, 240);
  assert.deepEqual(w.owned, ["cat-ears"]);
  assert.equal(w.days, 5);
  assert.equal(w.minutes, 300);
  assert.equal(w.title, "regular");
  assert.deepEqual(await s.claim(id, { balance: 5000 }), { ok: false, why: "done" });
  // two at once: still only one
  const s2 = await s.accountForDiscord("5555556");
  const both = await Promise.all([s.claim(s2.id, { balance: 100 }), s.claim(s2.id, { balance: 100 })]);
  assert.equal(both.filter((x) => x.ok).length, 1);
  assert.equal((await s.wallet(s2.id)).balance, 100);
  assert.equal((await s.wallet(id)).balance, 240);
  const [line] = await s.query("select delta from ledger where account_id = ?", id);
  assert.equal(line.delta, 300);
});

test("balances survive closing and reopening the file", async (t) => {
  const { mkdtempSync } = await import("node:fs");
  const { removeDir } = await import("./helpers.mjs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "suke-"));
  t.after(() => removeDir(dir));
  const path = join(dir, "db.sqlite");
  let s = await openStore(path);
  const { id } = await s.accountForDiscord("6666666");
  const token = await s.createSession(id);
  await s.credit([{ id, aura: 77, minutes: 3 }]);
  s.close();
  s = await openStore(path);
  assert.equal(await s.resolveSession(token), id);
  assert.equal((await s.wallet(id)).balance, 77);
  s.close();
});
