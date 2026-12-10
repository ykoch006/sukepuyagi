// everything the café keeps between restarts: accounts, sessions, profiles,
// wallets and what people own. built-in sqlite (node:sqlite), synchronous, so
// a purchase reads, checks and writes in one go with nothing in between.
// everything that touches the database goes through here; moving to postgres
// would mean this file (made async) and the handlers that call it.

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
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

export function openStore(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 2000;");
  db.exec(SCHEMA);

  const q = (sql) => db.prepare(sql);
  const st = {
    byDiscord: q("select id from accounts where discord_id = ?"),
    account: q("select id, role, created_at, migrated_at, banned_until from accounts where id = ?"),
    newAccount: q("insert into accounts (id, discord_id, created_at) values (?, ?, ?)"),
    newProfile: q("insert into profiles (account_id, public_id) values (?, ?)"),
    newWallet: q("insert into wallets (account_id) values (?)"),
    newPrefs: q("insert into prefs (account_id) values (?)"),
    profile: q("select public_id, name, look, bio, activity, interests, languages, show_time from profiles where account_id = ?"),
    setLook: q("update profiles set look = ? where account_id = ?"),
    setName: q("update profiles set name = ? where account_id = ?"),
    delAccount: q("delete from accounts where id = ?"),
    newSession: q("insert into sessions (token_hash, account_id, created_at, seen_at, expires_at) values (?, ?, ?, ?, ?)"),
    session: q("select account_id, seen_at, expires_at from sessions where token_hash = ?"),
    touchSession: q("update sessions set seen_at = ?, expires_at = ? where token_hash = ?"),
    endSession: q("delete from sessions where token_hash = ?"),
    endSessions: q("delete from sessions where account_id = ?"),
    sweepSessions: q("delete from sessions where expires_at <= ?"),
    wallet: q("select balance, earned, minutes, days, last_day from wallets where account_id = ?"),
    owned: q("select item from owned where account_id = ? order by at, item"),
    own: q("insert or ignore into owned (account_id, item, at) values (?, ?, ?)"),
    spend: q("update wallets set balance = balance - ? where account_id = ? and balance >= ?"),
    grant: q("update wallets set balance = balance + ?, earned = earned + ? where account_id = ?"),
    presence: q("update wallets set minutes = minutes + ?, days = days + ?, last_day = ? where account_id = ?"),
    carry: q("update wallets set balance = balance + ?, minutes = minutes + ?, days = max(days, ?) where account_id = ?"),
    migrated: q("update accounts set migrated_at = ? where id = ? and migrated_at is null"),
    log: q("insert into ledger (account_id, delta, reason, at) values (?, ?, ?, ?)"),
  };

  const tx = (fn) => {
    db.exec("begin immediate");
    try {
      const out = fn();
      db.exec("commit");
      return out;
    } catch (err) {
      db.exec("rollback");
      throw err;
    }
  };

  const parse = (s, fallback) => {
    try {
      return s ? JSON.parse(s) : fallback;
    } catch {
      return fallback;
    }
  };

  const store = {
    db,
    close: () => db.close(),

    // ── accounts ──
    // the account for this discord user, made if it's new. fresh says it was just made
    accountForDiscord(discordId, now = Date.now()) {
      const found = st.byDiscord.get(String(discordId));
      if (found) return { id: found.id, fresh: false };
      const id = randomUUID();
      tx(() => {
        st.newAccount.run(id, String(discordId), now);
        st.newProfile.run(id, randomBytes(8).toString("base64url"));
        st.newWallet.run(id);
        st.newPrefs.run(id);
      });
      return { id, fresh: true };
    },
    account(id) {
      return st.account.get(id) ?? null;
    },
    profile(id) {
      const p = st.profile.get(id);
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
      st.setLook.run(JSON.stringify(look), id);
    },
    saveName(id, name) {
      st.setName.run(name, id);
    },
    // gone for good: profile, wallet, what they own, sessions and the ledger go with it
    deleteAccount(id) {
      st.delAccount.run(id);
    },

    // ── sessions: only a hash of the token is ever kept ──
    createSession(accountId, now = Date.now()) {
      const token = randomBytes(32).toString("base64url");
      st.newSession.run(hashToken(token), accountId, now, now, now + SESSION_DAYS * DAY);
      return token;
    },
    // whose token this is, if it's still good. a day's use pushes it on
    resolveSession(token, now = Date.now()) {
      if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
      const h = hashToken(token);
      const s = st.session.get(h);
      if (!s) return null;
      if (s.expires_at <= now) {
        st.endSession.run(h);
        return null;
      }
      if (now - s.seen_at > DAY) st.touchSession.run(now, now + SESSION_DAYS * DAY, h);
      return s.account_id;
    },
    endSession(token) {
      st.endSession.run(hashToken(token));
    },
    endSessionHash(hash) {
      if (typeof hash === "string") st.endSession.run(hash);
    },
    endAllSessions(accountId) {
      st.endSessions.run(accountId);
    },

    // ── aura ──
    wallet(id) {
      const w = st.wallet.get(id);
      if (!w) return null;
      return {
        balance: w.balance,
        earned: w.earned,
        minutes: w.minutes,
        days: w.days,
        lastDay: w.last_day,
        owned: st.owned.all(id).map((r) => r.item),
        title: titleFor(w.days, w.minutes),
      };
    },
    ownedSet(id) {
      return new Set(st.owned.all(id).map((r) => r.item));
    },
    // whole minutes earned (aura) and spent here (minutes), for many accounts
    // at once, in one transaction. a new utc day counts towards the title
    credit(entries, now = Date.now()) {
      if (!entries.length) return;
      const day = utcDay(now);
      tx(() => {
        for (const { id, aura, minutes } of entries) {
          if (aura > 0) st.grant.run(aura, aura, id);
          if (minutes > 0) {
            const w = st.wallet.get(id);
            if (!w) continue;
            const newDay = w.last_day !== day ? 1 : 0;
            st.presence.run(minutes, newDay, day, id);
          }
        }
      });
    },
    // buy a special: it has to exist, not be yours already, and be affordable
    buy(id, item, now = Date.now()) {
      const price = PRICES.get(item);
      if (typeof item !== "string" || price === undefined) return { ok: false, why: "unknown" };
      return tx(() => {
        if (st.owned.all(id).some((r) => r.item === item)) return { ok: false, why: "owned" };
        const done = st.spend.run(price, id, price);
        if (done.changes !== 1) return { ok: false, why: "short" };
        st.own.run(id, item, now);
        st.log.run(id, -price, `buy:${item}`, now);
        return { ok: true };
      });
    },
    // the one time an account takes a browser's local progress (capped; see economy.mjs)
    claim(id, local, now = Date.now()) {
      const plan = planClaim(local);
      return tx(() => {
        const first = st.migrated.run(now, id);
        if (first.changes !== 1) return { ok: false, why: "done" };
        for (const item of plan.owned) st.own.run(id, item, now);
        st.carry.run(plan.aura, plan.minutes, plan.days, id);
        const worth = plan.aura + plan.owned.reduce((s, i) => s + PRICES.get(i), 0);
        st.log.run(id, worth, `carry:${plan.owned.join(",")}`, now);
        return { ok: true, plan };
      });
    },
    // account made in a browser that had nothing to bring: no carry-over offered later
    markMigrated(id, now = Date.now()) {
      st.migrated.run(now, id);
    },

    // housekeeping: expired sessions, and ledger lines older than a year
    sweep(now = Date.now()) {
      st.sweepSessions.run(now);
      db.prepare("delete from ledger where at < ?").run(now - 365 * DAY);
    },
  };
  return store;
}
