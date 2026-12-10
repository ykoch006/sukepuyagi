// the laptop's private things for signed-in people: notes, tasks, journal
// entries, calendar events and a few small settings. each is one item with an
// id the browser makes up; the server only keeps them and hands them back to
// the same account. it never reads them, and nobody else ever gets them.
//
// these are the checks on what comes in; the store keeps them (store.mjs) and
// the server wires them to the account on the connection (server.mjs).

// what can be kept, and how big one of each can be (bytes of json)
export const KINDS = {
  note: 32_000,
  mix: 6_000,
  task: 2_000,
  journal: 16_000,
  event: 2_000,
  calc: 4_000,
  pref: 8_000,
  // each browser's own day-by-day counts (statsdata.ts): 180 days of them
  stat: 24_000,
};
// how many live items of one kind an account can have
export const PER_KIND = 2_000;
// everything an account keeps, all kinds together
export const TOTAL = 2_000_000;
// one put message: this many items at most
export const PUT_MAX = 25;
// one reply to a pull: about this much, then "more"
export const PULL_BYTES = 200_000;
// the biggest message the socket takes: a full put with some room for the
// wrapping. everything other than a put still has to fit the old 2 kB
export const PUT_MESSAGE = 48_000;

const ID = /^[a-z0-9][a-z0-9-]{5,39}$/;

// one incoming item, or null. body null means "deleted"
export function cleanItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const { k, id, b } = raw;
  if (typeof k !== "string" || !Object.hasOwn(KINDS, k)) return null;
  if (typeof id !== "string" || !ID.test(id)) return null;
  if (b === null) return { kind: k, id, body: null, size: 0 };
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  let body;
  try {
    body = JSON.stringify(b);
  } catch {
    return null;
  }
  const size = Buffer.byteLength(body);
  if (size > KINDS[k]) return { kind: k, id, tooBig: true };
  return { kind: k, id, body, size };
}

// a whole put: a list of items, all good, or a reason it's turned down
export function cleanPut(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > PUT_MAX) return { why: "bad" };
  const out = [];
  const seen = new Set();
  for (const raw of items) {
    const it = cleanItem(raw);
    if (!it) return { why: "bad" };
    if (it.tooBig) return { why: "big" };
    const key = `${it.kind}/${it.id}`;
    if (seen.has(key)) return { why: "bad" };
    seen.add(key);
    out.push(it);
  }
  return { items: out };
}

// the revision a pull starts after: a whole number, 0 for everything
export const cleanSince = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
