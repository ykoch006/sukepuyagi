// checking what clients send: only known fields of the right shape get
// through, and anything else is dropped. kept apart from the server so the
// tests can reach it.

const COLOR = /^#[0-9a-f]{6}$/i;
export const WORD = /^[a-z][a-z-]{0,23}$/;
const COLORS = ["skin", "hair", "coat", "bag", "accent", "laptop"];
const WORDS = ["hairStyle", "face", "outfit", "glasses", "hat", "sticker", "drink", "title"];
// in your hands: only these
const HELD = new Set(["camcorder"]);
const FLAGS = ["headphones", "scarf", "earrings", "freckles"];

export function cleanLook(look) {
  if (!look || typeof look !== "object" || Array.isArray(look)) return null;
  const out = {};
  for (const k of COLORS) if (typeof look[k] === "string" && COLOR.test(look[k])) out[k] = look[k].toLowerCase();
  for (const k of WORDS) if (typeof look[k] === "string" && WORD.test(look[k])) out[k] = look[k];
  for (const k of FLAGS) if (typeof look[k] === "boolean") out[k] = look[k];
  if (HELD.has(look.held)) out.held = look.held;
  if (Array.isArray(look.specials)) out.specials = [...new Set(look.specials.filter((s) => typeof s === "string" && WORD.test(s)))].slice(0, 8);
  // a look needs at least the three base colours
  return out.skin && out.hair && out.coat ? out : null;
}

// what everyone else gets to see of a look. specials and the title only go
// out when the server can vouch for them: specials you own, the title it
// worked out. a guest's are their own business, shown only on their screen.
export function publicLook(look, { owned = null, title = null } = {}) {
  if (!look) return null;
  const { specials, title: _claimed, ...rest } = look;
  const out = { ...rest };
  if (owned && specials?.length) {
    const mine = specials.filter((s) => owned.has(s));
    if (mine.length) out.specials = mine;
  }
  if (title) out.title = title;
  return out;
}

// names: letters, digits and single spaces, lowercase, up to 20 characters
export function cleanName(name) {
  if (typeof name !== "string") return null;
  const n = name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/ +/g, " ").trim().slice(0, 20).trim();
  return n || null;
}

// chat lines: no control or invisible formatting characters, whitespace
// collapsed, capped in length
export function cleanText(text, max) {
  if (typeof text !== "string") return null;
  const t = text.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return t || null;
}

// short plain text from anywhere (youtube titles, notes)
export const plain = (text, max) => String(text ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);

// the address a connection came from. behind a proxy (render, cloudflare) the
// real one is in x-forwarded-for, but anything to the left of what our own
// proxies added could have been written by the client. hops says how many
// proxies we trust: 1 takes the last entry, 2 the one before it. "first" is
// the old behaviour, kept as the default so a deploy without the setting
// doesn't suddenly see everyone as one address.
export function clientIp(req, hops = "first") {
  const raw = String(req.headers["x-forwarded-for"] ?? "");
  const list = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const socket = req.socket?.remoteAddress ?? "";
  if (!list.length) return socket;
  if (hops === "first") return list[0];
  const n = Number(hops);
  if (!Number.isInteger(n) || n < 1) return socket;
  return list[Math.max(0, list.length - n)];
}
