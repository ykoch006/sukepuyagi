// everything the café keeps between restarts: accounts, sessions, profiles,
// wallets and what people own. it's sqlite, through the libsql client, which
// talks to either a plain local file (development, tests, a host with a disk)
// or a hosted turso database (free hosting, where the server's own disk is
// wiped on every restart). everything that touches the database goes through
// here. a purchase checks and spends in one write transaction, so it can't
// be spent twice.

import * as VAULT from "./vault.mjs";
import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PRICES, planClaim, titleFor, utcDay } from "./economy.mjs";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 60;
// friends and requests sent, together, per account
export const FRIENDS_MAX = 200;
// minutes at the same table before someone counts as a familiar face
export const FAMILIAR_MIN = 20;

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
-- the laptop's private things (vault.mjs). body null: deleted, kept so
-- other devices hear about it. rev: when it last changed, per account
create table if not exists items (
  account_id text not null references accounts(id) on delete cascade,
  kind text not null,
  id text not null,
  body text,
  size integer not null default 0,
  rev integer not null,
  updated_at integer not null,
  primary key (account_id, kind, id)
);
create index if not exists items_rev on items(account_id, rev);
-- friends: one row each way. state is 'out' (I asked), 'in' (they asked),
-- 'friend', or 'block' (mine only: they get no row, and can't ask again)
create table if not exists friends (
  account_id text not null references accounts(id) on delete cascade,
  other_id text not null references accounts(id) on delete cascade,
  state text not null,
  at integer not null,
  primary key (account_id, other_id)
);
create index if not exists friends_other on friends(other_id);
-- familiar faces: minutes two accounts spent at the same table, each way
create table if not exists together (
  account_id text not null references accounts(id) on delete cascade,
  other_id text not null references accounts(id) on delete cascade,
  minutes integer not null default 0,
  last_at integer not null,
  primary key (account_id, other_id)
);
create index if not exists together_other on together(other_id);
create table if not exists item_revs (
  account_id text primary key references accounts(id) on delete cascade,
  rev integer not null default 0
);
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
  const OWN_TABLES = ["sessions", "profiles", "prefs", "wallets", "owned", "ledger", "items", "item_revs"];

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
        [
          ...OWN_TABLES.map((t) => ({ sql: `delete from ${t} where account_id = ?`, args: [id] })),
          { sql: "delete from friends where account_id = ? or other_id = ?", args: [id, id] },
          { sql: "delete from together where account_id = ? or other_id = ?", args: [id, id] },
          { sql: "delete from accounts where id = ?", args: [id] },
        ],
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
    // ── the laptop's private things (see vault.mjs for the checks) ──
    // keep these items for this account, all or none: each gets the next
    // revision. turned down if it would go over the account's room
    async putItems(id, items, now = Date.now()) {
      return tx(async (x) => {
        for (const it of items) {
          const old = (await x("select size, body is not null as live from items where account_id = ? and kind = ? and id = ?", id, it.kind, it.id)).rows[0];
          it.was = old ? Number(old.size) : 0;
          it.wasLive = old ? !!old.live : false;
        }
        const used = Number((await x("select coalesce(sum(size), 0) as n from items where account_id = ?", id)).rows[0].n);
        const grow = items.reduce((n, it) => n + it.size - it.was, 0);
        if (grow > 0 && used + grow > VAULT.TOTAL) return { ok: false, why: "full" };
        const adds = new Map();
        for (const it of items) if (it.body !== null && !it.wasLive) adds.set(it.kind, (adds.get(it.kind) ?? 0) + 1);
        for (const [kind, n] of adds) {
          const live = Number((await x("select count(*) as n from items where account_id = ? and kind = ? and body is not null", id, kind)).rows[0].n);
          if (live + n > VAULT.PER_KIND) return { ok: false, why: "full" };
        }
        await x("insert into item_revs (account_id, rev) values (?, 0) on conflict(account_id) do nothing", id);
        await x("update item_revs set rev = rev + ? where account_id = ?", items.length, id);
        const top = Number((await x("select rev from item_revs where account_id = ?", id)).rows[0].rev);
        let rev = top - items.length;
        const revs = [];
        for (const it of items) {
          rev++;
          revs.push(rev);
          await x(
            `insert into items (account_id, kind, id, body, size, rev, updated_at) values (?, ?, ?, ?, ?, ?, ?)
             on conflict(account_id, kind, id) do update set body = excluded.body, size = excluded.size, rev = excluded.rev, updated_at = excluded.updated_at`,
            id, it.kind, it.id, it.body, it.size, rev, now,
          );
        }
        return { ok: true, revs, rev: top };
      });
    },
    // what changed after revision since, oldest first, about maxBytes of it.
    // more: there's still some after these
    async pullItems(id, since, maxBytes = VAULT.PULL_BYTES) {
      const rows = await all("select kind, id, body, rev from items where account_id = ? and rev > ? order by rev limit 500", id, since);
      const out = [];
      let bytes = 0;
      for (const r of rows) {
        if (out.length && bytes + (r.body?.length ?? 0) > maxBytes) break;
        bytes += r.body?.length ?? 0;
        out.push({ k: r.kind, id: r.id, b: r.body === null ? null : parse(r.body, null), r: Number(r.rev) });
      }
      const top = Number((await one("select rev from item_revs where account_id = ?", id))?.rev ?? 0);
      const last = out.length ? out[out.length - 1].r : top;
      return { items: out, rev: last, more: last < top };
    },
    // everything the laptop kept for this account, gone (tombstones too: other
    // devices start again from nothing; see forget in server.mjs)
    async forgetItems(id) {
      await db.batch(
        [
          { sql: "delete from items where account_id = ?", args: [id] },
          { sql: "delete from item_revs where account_id = ?", args: [id] },
        ],
        "write",
      );
    },
    // ── friends ──
    // everyone this account has a row for, with the name they go by
    async friends(id) {
      const rows = await all("select f.other_id, f.state, f.at, p.name, p.public_id from friends f join profiles p on p.account_id = f.other_id where f.account_id = ? order by f.at", id);
      return rows.map((r) => ({ id: r.other_id, state: r.state, at: r.at, name: r.name ?? "someone", publicId: r.public_id }));
    },
    accountByPublicId(publicId) {
      return one("select account_id from profiles where public_id = ?", String(publicId)).then((r) => r?.account_id ?? null);
    },
    // ask, or accept if they already asked. returns what happened
    async befriend(me, them, now = Date.now()) {
      if (!me || !them || me === them) return "no";
      return tx(async (x) => {
        const mine = (await x("select state from friends where account_id = ? and other_id = ?", me, them)).rows[0]?.state;
        const theirs = (await x("select state from friends where account_id = ? and other_id = ?", them, me)).rows[0]?.state;
        if (theirs === "block") return "no";
        if (mine === "friend" || mine === "out") return mine;
        if (mine === "in") {
          await x("update friends set state = 'friend', at = ? where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)", now, me, them, them, me);
          return "friend";
        }
        const n = (await x("select count(*) as n from friends where account_id = ? and state in ('friend', 'out')", me)).rows[0].n;
        if (Number(n) >= FRIENDS_MAX) return "full";
        // a block of mine is lifted by asking
        await x("insert or replace into friends (account_id, other_id, state, at) values (?, ?, 'out', ?)", me, them, now);
        await x("insert or replace into friends (account_id, other_id, state, at) values (?, ?, 'in', ?)", them, me, now);
        return "out";
      });
    },
    // unfriend, cancel, or turn down: both rows go
    unfriend(me, them) {
      return run("delete from friends where (account_id = ? and other_id = ? and state != 'block') or (account_id = ? and other_id = ? and state != 'block')", me, them, them, me);
    },
    block(me, them, now = Date.now()) {
      if (!me || !them || me === them) return;
      return db.batch(
        [
          { sql: "delete from friends where account_id = ? and other_id = ?", args: [them, me] },
          { sql: "insert or replace into friends (account_id, other_id, state, at) values (?, ?, 'block', ?)", args: [me, them, now] },
        ],
        "write",
      );
    },
    unblock(me, them) {
      return run("delete from friends where account_id = ? and other_id = ? and state = 'block'", me, them);
    },
    // does either block the other?
    async blocked(a, b) {
      return !!(await one("select 1 from friends where state = 'block' and ((account_id = ? and other_id = ?) or (account_id = ? and other_id = ?))", a, b, b, a));
    },

    // a minute more at the same table, for each pair (both ways)
    together(pairs, now = Date.now()) {
      if (!pairs.length) return;
      const up = "insert into together (account_id, other_id, minutes, last_at) values (?, ?, 1, ?) on conflict (account_id, other_id) do update set minutes = minutes + 1, last_at = excluded.last_at";
      return db.batch(pairs.flatMap(([a, b]) => [{ sql: up, args: [a, b, now] }, { sql: up, args: [b, a, now] }]), "write");
    },
    // people you've often sat with lately, who aren't already on your list either way
    async familiar(id, { minMinutes = FAMILIAR_MIN, since = Date.now() - 60 * 86400_000, limit = 12 } = {}) {
      const rows = await all(
        `select t.other_id, t.minutes, t.last_at, p.name, p.public_id from together t join profiles p on p.account_id = t.other_id
         where t.account_id = ? and t.minutes >= ? and t.last_at >= ?
           and not exists (select 1 from friends f where (f.account_id = t.account_id and f.other_id = t.other_id) or (f.account_id = t.other_id and f.other_id = t.account_id and f.state = 'block'))
         order by t.minutes desc limit ?`,
        id,
        minMinutes,
        since,
        limit,
      );
      return rows.map((r) => ({ id: r.other_id, name: r.name ?? "someone", publicId: r.public_id, minutes: r.minutes, at: r.last_at }));
    },

    async itemsUsed(id) {
      return Number((await one("select coalesce(sum(size), 0) as n from items where account_id = ?", id)).n);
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
