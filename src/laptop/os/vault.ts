// the laptop's private things (notes, tasks, journal, events…), kept in this
// browser and, for signed-in people, on the café's server too.
//
// every thing is one item with a random id, in a collection by kind. a guest's
// live only here. once you sign in they move into your account: this browser
// keeps a copy under your account's key, sends what changed a few at a time,
// and asks the server for what changed elsewhere since it last looked. last
// write to reach the server wins. signing out sends what's left and then
// wipes the account's copy from this browser, so the next person at this
// computer doesn't see it.
//
// the server side is server/vault.mjs. what's in an item is the app's
// business; every app checks what it reads back (clean), because storage can
// hold anything.

export type Kind = "note" | "task" | "journal" | "event" | "calc" | "pref" | "stat" | "mix";
// the same sizes as server/vault.mjs, so nothing is sent that would be turned down
export const MAX_SIZE: Record<Kind, number> = { note: 32_000, task: 2_000, journal: 16_000, event: 2_000, calc: 4_000, pref: 8_000, stat: 24_000, mix: 6_000 };
const KINDS = Object.keys(MAX_SIZE) as Kind[];
const PUT_MAX = 25;
const PUT_BYTES = 40_000;
const SEND_AFTER = 1500;

type Stored = { b: object | null; at: number };
type Meta = { rev: number; dirty: string[] };

export type Status = "guest" | "saving" | "saved" | "offline" | "full" | "too big";

export type Item<T> = T & { id: string; at: number };
export type Collection<T> = {
  all(): Item<T>[];
  get(id: string): Item<T> | undefined;
  // a new one (no id) or a change; turned down (false) if it's too big to keep
  put(body: T, id?: string): Item<T> | null;
  remove(id: string): void;
  onChange(f: () => void): () => void;
};

type Transport = {
  put(q: number, items: { k: Kind; id: string; b: object | null }[]): void;
  pull(q: number, since: number): void;
  forget(): void;
};

const GUEST = "guest";
const key = (scope: string, what: string) => `sukepuyagi.vault.${scope}.${what}`;
const LAST = "sukepuyagi.vault.last";
const bytes = (s: string) => new TextEncoder().encode(s).length;
const read = <T>(k: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};
const drop = (k: string) => {
  try {
    localStorage.removeItem(k);
  } catch {}
};

export const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, (x) => x.toString(36).padStart(2, "0")).join("").slice(0, 16);
};

export function createVault() {
  // which copy is in use: the guest's, or an account's (by its key from the server)
  let scope = GUEST;
  // signed in and connected: changes go to the server
  let link: Transport | null = null;
  // the account's key is known (from this visit or the last one)
  let owned = false;
  const data = new Map<Kind, Map<string, Stored>>();
  let meta: Meta = { rev: 0, dirty: [] };
  // each item's edit count, so a reply only clears what hasn't changed since
  const edits = new Map<string, number>();
  const listeners = new Map<Kind, Set<() => void>>();
  const statusListeners = new Set<(s: Status) => void>();
  let status: Status = "guest";
  let q = 0;
  let inFlight: { q: number; sent: [string, number][] } | null = null;
  let pulling = 0;
  let timer = 0;
  let movedCount = 0;

  const setStatus = (s: Status) => {
    if (s === status) return;
    status = s;
    statusListeners.forEach((f) => f(s));
  };
  const changed = (kind: Kind) => listeners.get(kind)?.forEach((f) => f());

  const load = (s: string) => {
    scope = s;
    data.clear();
    for (const k of KINDS) data.set(k, new Map(Object.entries(read<Record<string, Stored>>(key(s, k), {}))));
    meta = read<Meta>(key(s, "meta"), { rev: 0, dirty: [] });
    if (!Number.isSafeInteger(meta.rev) || !Array.isArray(meta.dirty)) meta = { rev: 0, dirty: [] };
    edits.clear();
    KINDS.forEach(changed);
  };
  const saveKind = (kind: Kind) => {
    const ok = write(key(scope, kind), Object.fromEntries(data.get(kind)!));
    if (!ok) setStatus("full");
    return ok;
  };
  const saveMeta = () => write(key(scope, "meta"), meta);

  const markDirty = (ref: string) => {
    if (scope === GUEST) return;
    if (!meta.dirty.includes(ref)) meta.dirty.push(ref);
    edits.set(ref, (edits.get(ref) ?? 0) + 1);
    saveMeta();
    if (link) {
      setStatus("saving");
      clearTimeout(timer);
      timer = window.setTimeout(flush, SEND_AFTER);
    } else setStatus("offline");
  };

  // send the next batch of what changed
  const flush = () => {
    clearTimeout(timer);
    if (!link || inFlight || pulling || !meta.dirty.length) {
      if (link && !meta.dirty.length && !inFlight && !pulling && status === "saving") setStatus("saved");
      return;
    }
    const items: { k: Kind; id: string; b: object | null }[] = [];
    const sent: [string, number][] = [];
    let used = 0;
    for (const ref of meta.dirty) {
      const [k, id] = ref.split("/") as [Kind, string];
      const it = data.get(k)?.get(id);
      const b = it ? it.b : null;
      const size = b ? bytes(JSON.stringify(b)) : 0;
      if (items.length && (items.length >= PUT_MAX || used + size > PUT_BYTES)) break;
      used += size;
      items.push({ k, id, b });
      sent.push([ref, edits.get(ref) ?? 0]);
    }
    inFlight = { q: ++q, sent };
    link.put(inFlight.q, items);
  };

  const pull = () => {
    if (!link) return;
    pulling = ++q;
    link.pull(pulling, meta.rev);
  };

  // what the server sent back (net passes every vault message here)
  function handle(m: any) {
    if (!m || typeof m !== "object") return;
    if (m.t === "items" && m.q === pulling) {
      const touched = new Set<Kind>();
      for (const it of Array.isArray(m.items) ? m.items : []) {
        const k = it?.k as Kind;
        if (!data.has(k) || typeof it.id !== "string") continue;
        const ref = `${k}/${it.id}`;
        // something changed here and not sent yet: this browser's wins
        if (meta.dirty.includes(ref)) continue;
        const map = data.get(k)!;
        if (it.b === null || typeof it.b !== "object") map.delete(it.id);
        else map.set(it.id, { b: it.b, at: Number(it.b.at) || Date.now() });
        touched.add(k);
      }
      if (Number.isSafeInteger(m.rev) && m.rev > meta.rev) meta.rev = m.rev;
      touched.forEach((k) => {
        saveKind(k);
        changed(k);
      });
      saveMeta();
      if (m.more) pull();
      else {
        pulling = 0;
        if (meta.dirty.length) flush();
        else setStatus("saved");
      }
    } else if (m.t === "putok" && inFlight && m.q === inFlight.q) {
      const revs: number[] = Array.isArray(m.revs) ? m.revs : [];
      // our own changes, numbered straight after what we'd seen: move along
      if (revs[0] === meta.rev + 1 && Number.isSafeInteger(m.rev)) meta.rev = m.rev;
      for (const [ref, n] of inFlight.sent) if ((edits.get(ref) ?? 0) === n) meta.dirty = meta.dirty.filter((r) => r !== ref);
      inFlight = null;
      saveMeta();
      if (meta.dirty.length) flush();
      else {
        setStatus("saved");
        afterSent.splice(0).forEach((f) => f());
      }
    } else if (m.t === "vaultno" && inFlight && m.q === inFlight.q) {
      const why = String(m.why);
      const batch = inFlight;
      inFlight = null;
      if (why === "slow") {
        timer = window.setTimeout(flush, 3000);
        return;
      }
      if (why === "big" || why === "bad") {
        // shouldn't happen (sizes are checked here first): don't keep sending it
        for (const [ref] of batch.sent) meta.dirty = meta.dirty.filter((r) => r !== ref);
        saveMeta();
        setStatus("too big");
        return;
      }
      // full: kept here, sent again when something's deleted
      setStatus(why === "full" ? "full" : "offline");
    } else if (m.t === "vaultno" && m.q === pulling) {
      pulling = 0;
      if (m.why === "slow") window.setTimeout(pull, 3000);
    }
  }

  const afterSent: (() => void)[] = [];

  // the last account signed in here, so its things show before the server answers
  const last = read<string | null>(LAST, null);

  return {
    handle,
    get status() {
      return status;
    },
    get signedIn() {
      return scope !== GUEST;
    },
    onStatus(f: (s: Status) => void) {
      statusListeners.add(f);
    },
    // the page opened with a saved sign-in: show that account's copy for now
    resumeLast(hasToken: boolean) {
      if (hasToken && last) {
        load(last);
        owned = true;
        setStatus("offline");
      } else load(GUEST);
    },
    // the server said who you are: an account (its key) or a guest (null)
    connect(accountKey: string | null, transport: Transport | null) {
      if (!accountKey || !transport) {
        link = null;
        if (scope !== GUEST && !owned) load(GUEST);
        if (scope === GUEST) setStatus("guest");
        else setStatus("offline");
        return;
      }
      if (scope !== accountKey) {
        // someone else's copy shouldn't still be here, but don't mix them
        if (scope !== GUEST) forgetLocal(scope);
        const guest = new Map(KINDS.map((k) => [k, read<Record<string, Stored>>(key(GUEST, k), {})]));
        load(accountKey);
        // a guest's things move into the account the first time it's used here
        let moved = 0;
        for (const [k, items] of guest)
          for (const [id, it] of Object.entries(items)) {
            if (data.get(k)!.has(id) || !it?.b) continue;
            data.get(k)!.set(id, it);
            meta.dirty.push(`${k}/${id}`);
            moved++;
          }
        if (moved) {
          KINDS.forEach((k) => saveKind(k));
          saveMeta();
          forgetLocal(GUEST);
          KINDS.forEach(changed);
          movedCount = moved;
        }
      }
      owned = true;
      write(LAST, accountKey);
      link = transport;
      inFlight = null;
      setStatus(meta.dirty.length ? "saving" : "saved");
      pull();
    },
    // how many guest things were moved into the account just now (once)
    takeMoved() {
      const n = movedCount;
      movedCount = 0;
      return n;
    },
    // the connection dropped: keep working here, send when it's back
    offline() {
      link = null;
      inFlight = null;
      pulling = 0;
      if (scope !== GUEST) setStatus("offline");
    },
    // about to sign out: send what's waiting first (gives up after a while)
    whenSent(f: () => void, ms = 4000) {
      if (!link || (!meta.dirty.length && !inFlight)) return f();
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        f();
      };
      afterSent.push(go);
      flush();
      window.setTimeout(go, ms);
    },
    // signed out or the account's gone: this browser forgets the account's copy
    signedOut() {
      if (scope !== GUEST) forgetLocal(scope);
      drop(LAST);
      owned = false;
      link = null;
      load(GUEST);
      setStatus("guest");
    },
    // delete everything the laptop keeps, here and (signed in) on the server.
    // signed in, it needs the server: false if it can't be reached right now
    forgetAll() {
      if (scope !== GUEST) {
        if (!link) return false;
        link.forget();
        inFlight = null;
      }
      const was = scope;
      forgetLocal(scope);
      load(was);
      meta = { rev: 0, dirty: [] };
      saveMeta();
      return true;
    },
    // every item, for "export everything"
    exportAll() {
      const out: Record<string, unknown[]> = {};
      for (const [k, map] of data) out[k] = [...map].map(([id, it]) => ({ id, ...it.b }));
      return out;
    },
    collection<T extends object>(kind: Kind, clean: (raw: any) => T | null): Collection<T> {
      const map = () => data.get(kind)!;
      const view = (id: string, it: Stored): Item<T> | null => {
        if (!it?.b) return null;
        const c = clean(it.b);
        return c ? ({ ...c, id, at: it.at } as Item<T>) : null;
      };
      return {
        all() {
          const out: Item<T>[] = [];
          for (const [id, it] of map()) {
            const v = view(id, it);
            if (v) out.push(v);
          }
          return out;
        },
        get(id) {
          const it = map().get(id);
          return it ? (view(id, it) ?? undefined) : undefined;
        },
        put(body, id = newId()) {
          const at = Date.now();
          const b = { ...body, at } as object;
          delete (b as any).id;
          if (bytes(JSON.stringify(b)) > MAX_SIZE[kind]) return null;
          const before = map().get(id);
          map().set(id, { b, at });
          if (!saveKind(kind)) {
            if (before) map().set(id, before);
            else map().delete(id);
            return null;
          }
          markDirty(`${kind}/${id}`);
          changed(kind);
          return { ...body, id, at } as Item<T>;
        },
        remove(id) {
          if (!map().delete(id)) return;
          saveKind(kind);
          markDirty(`${kind}/${id}`);
          changed(kind);
        },
        onChange(f) {
          if (!listeners.has(kind)) listeners.set(kind, new Set());
          listeners.get(kind)!.add(f);
          return () => listeners.get(kind)!.delete(f);
        },
      };
    },
  };

  function forgetLocal(s: string) {
    for (const k of KINDS) drop(key(s, k));
    drop(key(s, "meta"));
  }
}

export type Vault = ReturnType<typeof createVault>;
