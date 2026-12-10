// everything the café keeps between restarts: accounts, sessions, profiles,
// wallets and what people own. it's sqlite, through the libsql client, which
// talks to either a plain local file (development, tests, a host with a disk)
// or a hosted turso database (free hosting, where the server's own disk is
// wiped on every restart). everything that touches the database goes through
// here. a purchase checks and spends in one write transaction, so it can't
// be spent twice.

import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PRICES, planClaim, titleFor, utcDay } from "./economy.mjs";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 60;

const SCHEMA = `
create table if not exists accounts (
  id text primary key,
  discord_id text unique,
  role text not null default 'member',
  created_at integer not null,
  migrated_at integer,
  banned_until integer
);
create table if not exists sessions (
  token_hash text primary key,
  account_id text not null references accounts(id) on delete cascade,
  created_at integer not null,
  seen_at integer not null,
  expires_at integer not null
);
create index if not exists sessions_account on sessions(account_id);
create table if not exists profiles (
  account_id text primary key references accounts(id) on delete cascade,
  public_id text not null unique,
  name text,
  look text,
  bio text not null default '',
  activity text not null default '',
  interests text not null default '[]',
  languages text not null default '[]',
  show_time integer not null default 0
);
create table if not exists prefs (
  account_id text primary key references accounts(id) on delete cascade,
  data text not null default '{}'
);
create table if not exists wallets (
  account_id text primary key references accounts(id) on delete cascade,
  balance integer not null default 0,
  earned integer not null default 0,
  minutes integer not null default 0,
  days integer not null default 0,
  last_day text not null default ''
);
create table if not exists owned (
  account_id text not null references accounts(id) on delete cascade,
  item text not null,
  at integer not null,
  primary key (account_id, item)
);
create table if not exists ledger (
  id integer primary key autoincrement,
  account_id text not null references accounts(id) on delete cascade,
  delta integer not null,
  reason text not null,
  at integer not null
);
create index if not exists ledger_at on ledger(at);
`;

export const hashToken = (token) => createHash("sha256").update(String(token)).digest("hex");

// where: a libsql:// (turso) url, ":memory:", or a path to a local file
export async function openStore(where, authToken) {
  let url = where;
  if (where !== ":memory:" && !/^(libsql|https?|wss?|file):/.test(where)) {
    mkdirSync(dirname(where), { recursive: true });
    url = pathToFileURL(where).href;
  }
  const client = createClient({ url, authToken: authToken || undefined, intMode: "number" });
  await client.executeMultiple(`pragma foreign_keys = on; ${SCHEMA}`);
  const localFile = url.startsWith("file:");
  if (localFile) await client.execute("pragma journal_mode = wal");

  // a local file or :memory: has one connection, and anything else that
  // touches it while a transaction is open fails rather than waiting. so
  // locally every call takes its turn. a hosted database copes by itself
  const single = localFile || url === ":memory:";
  let turn = Promise.resolve();
  const inTurn = (fn) => {
    if (!single) return fn();
    const go = turn.then(fn, fn);
    turn = go.catch(() => {});
    return go;
  };
  const db = {
    execute: (q) => inTurn(() => client.execute(q)),
    batch: (qs, mode) => inTurn(() => client.batch(qs, mode)),
  };

  const one = async (sql, ...args) => (await db.execute({ sql, args })).rows[0] ?? null;
  const all = async (sql, ...args) => (await db.execute({ sql, args })).rows;
  const run = (sql, ...args) => db.execute({ sql, args });
  // a write transaction: fn gets an execute(sql, ...args); thrown means rolled back
  const tx = (fn) => inTurn(() => transact(fn));
  const transact = async (fn) => {
    const t = await client.transaction("write");
    try {
      await t.execute("pragma foreign_keys = on").catch(() => {});
      const out = await fn((sql, ...args) => t.execute({ sql, args }));
      await t.commit();
      return out;
    } catch (err) {
      await t.rollback().catch(() => {});
      throw err;
    } finally {
      t.close();
    }
  };
  // deletes go one table at a time too, so they hold whether or not the
  // database enforces foreign keys on this connection
  const OWN_TABLES = ["sessions", "profiles", "prefs", "wallets", "owned", "ledger"];

  const parse = (s, fallback) => {
    try {
      return s ? JSON.parse(s) : fallback;
    } catch {
      return fallback;
    }
  };
  const ownedOf = async (id) => (await all("select item from owned where account_id = ? order by at, item", id)).map((r) => r.item);

  return {
    db,
    // for tests and admin scripts: rows for a query
    query: all,
    close: () => client.close(),

    // ── accounts ──
    // the account for this discord user, made if it's new. fresh says it was just made
    async accountForDiscord(discordId, now = Date.now()) {
      const found = await one("select id from accounts where discord_id = ?", String(discordId));
      if (found) return { id: found.id, fresh: false };
      const id = randomUUID();
      await db.batch(
        [
          { sql: "insert into accounts (id, discord_id, created_at) values (?, ?, ?)", args: [id, String(discordId), now] },
          { sql: "insert into profiles (account_id, public_id) values (?, ?)", args: [id, randomBytes(8).toString("base64url")] },
          { sql: "insert into wallets (account_id) values (?)", args: [id] },
          { sql: "insert into prefs (account_id) values (?)", args: [id] },
        ],
        "write",
      );
      return { id, fresh: true };
    },
    account(id) {
      return one("select id, role, created_at, migrated_at, banned_until from accounts where id = ?", id);
    },
    async profile(id) {
      const p = await one("select public_id, name, look, bio, activity, interests, languages, show_time from profiles where account_id = ?", id);
      if (!p) return null;
      return {
        publicId: p.public_id,
        name: p.name,
        look: parse(p.look, null),
        bio: p.bio,
        activity: p.activity,
        interests: parse(p.interests, []),
        languages: parse(p.languages, []),
        showTime: !!p.show_time,
      };
    },
    saveLook(id, look) {
      return run("update profiles set look = ? where account_id = ?", JSON.stringify(look), id);
    },
    saveName(id, name) {
      return run("update profiles set name = ? where account_id = ?", name, id);
    },
    // gone for good: profile, wallet, what they own, sessions and the ledger go with it
    deleteAccount(id) {
      return db.batch(
        [...OWN_TABLES.map((t) => ({ sql: `delete from ${t} where account_id = ?`, args: [id] })), { sql: "delete from accounts where id = ?", args: [id] }],
        "write",
      );
    },

    // ── sessions: only a hash of the token is ever kept ──
    async createSession(accountId, now = Date.now()) {
      const token = randomBytes(32).toString("base64url");
      await run("insert into sessions (token_hash, account_id, created_at, seen_at, expires_at) values (?, ?, ?, ?, ?)", hashToken(token), accountId, now, now, now + SESSION_DAYS * DAY);
      return token;
    },
    // whose token this is, if it's still good. a day's use pushes it on
    async resolveSession(token, now = Date.now()) {
      if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
      const h = hashToken(token);
      const s = await one("select account_id, seen_at, expires_at from sessions where token_hash = ?", h);
      if (!s) return null;
      if (s.expires_at <= now) {
        await run("delete from sessions where token_hash = ?", h);
        return null;
      }
      if (now - s.seen_at > DAY) await run("update sessions set seen_at = ?, expires_at = ? where token_hash = ?", now, now + SESSION_DAYS * DAY, h);
      return s.account_id;
    },
    endSession(token) {
      return run("delete from sessions where token_hash = ?", hashToken(token));
    },
    async endSessionHash(hash) {
      if (typeof hash === "string") await run("delete from sessions where token_hash = ?", hash);
    },
    endAllSessions(accountId) {
      return run("delete from sessions where account_id = ?", accountId);
    },

    // ── aura ──
    async wallet(id) {
      const w = await one("select balance, earned, minutes, days, last_day from wallets where account_id = ?", id);
      if (!w) return null;
      return {
        balance: w.balance,
        earned: w.earned,
        minutes: w.minutes,
        days: w.days,
        lastDay: w.last_day,
        owned: await ownedOf(id),
        title: titleFor(w.days, w.minutes),
      };
    },
    // whole minutes earned (aura) and spent here (minutes), for many accounts
    // at once, in one batch. a new utc day counts towards the title
    async credit(entries, now = Date.now()) {
      if (!entries.length) return;
      const day = utcDay(now);
      const stmts = [];
      for (const { id, aura, minutes } of entries) {
        if (aura > 0) stmts.push({ sql: "update wallets set balance = balance + ?, earned = earned + ? where account_id = ?", args: [aura, aura, id] });
        if (minutes > 0)
          stmts.push({
            sql: "update wallets set minutes = minutes + ?, days = days + (case when last_day = ? then 0 else 1 end), last_day = ? where account_id = ?",
            args: [minutes, day, day, id],
          });
      }
      if (stmts.length) await db.batch(stmts, "write");
    },
    // buy a special: it has to exist, not be yours already, and be affordable
    async buy(id, item, now = Date.now()) {
      const price = PRICES.get(item);
      if (typeof item !== "string" || price === undefined) return { ok: false, why: "unknown" };
      return tx(async (x) => {
        if ((await x("select 1 from owned where account_id = ? and item = ?", id, item)).rows.length) return { ok: false, why: "owned" };
        const spent = await x("update wallets set balance = balance - ? where account_id = ? and balance >= ?", price, id, price);
        if (spent.rowsAffected !== 1) return { ok: false, why: "short" };
        await x("insert into owned (account_id, item, at) values (?, ?, ?)", id, item, now);
        await x("insert into ledger (account_id, delta, reason, at) values (?, ?, ?, ?)", id, -price, `buy:${item}`, now);
        return { ok: true };
      });
    },
    // the one time an account takes a browser's local progress (capped; see economy.mjs)
    async claim(id, local, now = Date.now()) {
      const plan = planClaim(local);
      return tx(async (x) => {
        const first = await x("update accounts set migrated_at = ? where id = ? and migrated_at is null", now, id);
        if (first.rowsAffected !== 1) return { ok: false, why: "done" };
        for (const item of plan.owned) await x("insert or ignore into owned (account_id, item, at) values (?, ?, ?)", id, item, now);
        await x("update wallets set balance = balance + ?, minutes = minutes + ?, days = max(days, ?) where account_id = ?", plan.aura, plan.minutes, plan.days, id);
        const worth = plan.aura + plan.owned.reduce((s, i) => s + PRICES.get(i), 0);
        await x("insert into ledger (account_id, delta, reason, at) values (?, ?, ?, ?)", id, worth, `carry:${plan.owned.join(",")}`, now);
        return { ok: true, plan };
      });
    },

    // housekeeping: expired sessions, and ledger lines older than a year
    sweep(now = Date.now()) {
      return db.batch(
        [
          { sql: "delete from sessions where expires_at <= ?", args: [now] },
          { sql: "delete from ledger where at < ?", args: [now - 365 * DAY] },
        ],
        "write",
      );
    },
  };
}
