import test from "node:test";
import assert from "node:assert/strict";
import { hashToken, openStore } from "../server/store.mjs";

const DAY = 86400000;
const fresh = () => openStore(":memory:");

test("accounts: one per discord user, with an empty public profile", () => {
  const s = fresh();
  const a = s.accountForDiscord("123456789");
  assert.equal(a.fresh, true);
  assert.equal(s.accountForDiscord("123456789").id, a.id);
  assert.equal(s.accountForDiscord("123456789").fresh, false);
  const p = s.profile(a.id);
  assert.notEqual(p.publicId, "123456789");
  assert.equal(p.bio, "");
  assert.equal(p.activity, "");
  assert.deepEqual(p.interests, []);
  assert.equal(p.showTime, false);
});

test("sessions: only the hash is stored; expiry and sign-out", () => {
  const s = fresh();
  const { id } = s.accountForDiscord("1111111");
  const t0 = 1_000_000;
  const token = s.createSession(id, t0);
  const rows = s.db.prepare("select token_hash from sessions").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, hashToken(token));
  assert.ok(!JSON.stringify(rows).includes(token));
  assert.equal(s.resolveSession(token, t0 + 1000), id);
  assert.equal(s.resolveSession("x".repeat(43), t0), null);
  assert.equal(s.resolveSession(12345, t0), null);
  // a use after a day pushes expiry on; untouched for 60 days, it's gone
  assert.equal(s.resolveSession(token, t0 + 2 * DAY), id);
  assert.equal(s.resolveSession(token, t0 + 2 * DAY + 61 * DAY), null);
  assert.equal(s.db.prepare("select count(*) n from sessions").get().n, 0);
  const t2 = s.createSession(id);
  const t3 = s.createSession(id);
  s.endSession(t2);
  assert.equal(s.resolveSession(t2), null);
  assert.equal(s.resolveSession(t3), id);
  s.endAllSessions(id);
  assert.equal(s.resolveSession(t3), null);
});

test("delete: everything about the account goes", () => {
  const s = fresh();
  const { id } = s.accountForDiscord("2222222");
  const token = s.createSession(id);
  s.credit([{ id, aura: 100, minutes: 5 }]);
  s.buy(id, "cat-ears");
  s.deleteAccount(id);
  assert.equal(s.account(id), null);
  assert.equal(s.resolveSession(token), null);
  for (const t of ["profiles", "wallets", "owned", "sessions", "ledger", "prefs"]) assert.equal(s.db.prepare(`select count(*) n from ${t}`).get().n, 0, t);
  // the same discord user can start again
  assert.equal(s.accountForDiscord("2222222").fresh, true);
});

test("buying: checked and atomic", () => {
  const s = fresh();
  const { id } = s.accountForDiscord("3333333");
  assert.deepEqual(s.buy(id, "crown"), { ok: false, why: "unknown" });
  assert.deepEqual(s.buy(id, { toString: () => "suit" }), { ok: false, why: "unknown" });
  assert.deepEqual(s.buy(id, "cat-ears"), { ok: false, why: "short" });
  s.credit([{ id, aura: 70, minutes: 0 }]);
  assert.deepEqual(s.buy(id, "cat-ears"), { ok: true });
  assert.deepEqual(s.buy(id, "cat-ears"), { ok: false, why: "owned" });
  const w = s.wallet(id);
  assert.equal(w.balance, 10);
  assert.equal(w.earned, 70);
  assert.deepEqual(w.owned, ["cat-ears"]);
  assert.deepEqual(s.buy(id, "blindfold"), { ok: false, why: "short" });
  assert.equal(s.wallet(id).balance, 10);
});

test("credit: minutes and days for titles", () => {
  const s = fresh();
  const { id } = s.accountForDiscord("4444444");
  const d1 = Date.UTC(2026, 0, 1, 10);
  s.credit([{ id, aura: 1, minutes: 1 }], d1);
  s.credit([{ id, aura: 1, minutes: 1 }], d1 + 60000);
  assert.equal(s.wallet(id).days, 1);
  s.credit([{ id, aura: 0, minutes: 44 }], d1 + DAY);
  const w = s.wallet(id);
  assert.equal(w.days, 2);
  assert.equal(w.minutes, 46);
  assert.equal(w.balance, 2);
  assert.equal(w.title, "visitor");
});

test("claim: once per account, capped", () => {
  const s = fresh();
  const { id } = s.accountForDiscord("5555555");
  const r = s.claim(id, { balance: 5000, owned: ["cat-ears"], days: 40, minutes: 9000 });
  assert.equal(r.ok, true);
  const w = s.wallet(id);
  assert.equal(w.balance, 240);
  assert.deepEqual(w.owned, ["cat-ears"]);
  assert.equal(w.days, 5);
  assert.equal(w.minutes, 300);
  assert.equal(w.title, "regular");
  assert.deepEqual(s.claim(id, { balance: 5000 }), { ok: false, why: "done" });
  assert.equal(s.wallet(id).balance, 240);
  const line = s.db.prepare("select delta, reason from ledger where account_id = ?").get(id);
  assert.equal(line.delta, 300);
});

test("balances survive closing and reopening the file", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "suke-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "db.sqlite");
  let s = openStore(path);
  const { id } = s.accountForDiscord("6666666");
  const token = s.createSession(id);
  s.credit([{ id, aura: 77, minutes: 3 }]);
  s.close();
  s = openStore(path);
  assert.equal(s.resolveSession(token), id);
  assert.equal(s.wallet(id).balance, 77);
  s.close();
});
