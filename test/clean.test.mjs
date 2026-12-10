import test from "node:test";
import assert from "node:assert/strict";
import { cleanLook, cleanName, cleanText, clientIp, publicLook } from "../server/clean.mjs";

const base = { skin: "#ECD2BE", hair: "#000000", coat: "#111111" };

test("looks: only known fields of the right shape", () => {
  assert.equal(cleanLook(null), null);
  assert.equal(cleanLook([]), null);
  assert.equal(cleanLook({ skin: "#fff" }), null);
  const l = cleanLook({ ...base, face: "smile", hat: "<script>", headphones: "yes", evil: 1, specials: ["suit", "suit", "Bad!", 3] });
  assert.deepEqual(l, { skin: "#ecd2be", hair: "#000000", coat: "#111111", face: "smile", specials: ["suit"] });
});

test("public looks: guests show no specials or title", () => {
  const l = cleanLook({ ...base, specials: ["suit"], title: "furniture" });
  assert.deepEqual(publicLook(l), { skin: "#ecd2be", hair: "#000000", coat: "#111111" });
});

test("public looks: accounts show only what they own, and the server's title", () => {
  const l = cleanLook({ ...base, specials: ["suit", "cat-ears"], title: "furniture" });
  const out = publicLook(l, { owned: new Set(["cat-ears"]), title: "visitor" });
  assert.deepEqual(out.specials, ["cat-ears"]);
  assert.equal(out.title, "visitor");
});

test("names and chat are cleaned", () => {
  assert.equal(cleanName("  Quiet​  HERON!! "), "quiet heron");
  assert.equal(cleanName(""), null);
  assert.equal(cleanName(5), null);
  assert.equal(cleanText("hi‮there\n\nfriend", 200), "hi there friend");
  assert.equal(cleanText("x".repeat(500), 200).length, 200);
});

test("client address: forwarded-for hops", () => {
  const req = (xff) => ({ headers: xff ? { "x-forwarded-for": xff } : {}, socket: { remoteAddress: "10.0.0.1" } });
  assert.equal(clientIp(req()), "10.0.0.1");
  assert.equal(clientIp(req("1.1.1.1, 2.2.2.2")), "1.1.1.1");
  // with one trusted proxy, a client-written left part is ignored
  assert.equal(clientIp(req("6.6.6.6, 2.2.2.2"), "1"), "2.2.2.2");
  assert.equal(clientIp(req("6.6.6.6, 2.2.2.2, 3.3.3.3"), "2"), "2.2.2.2");
  assert.equal(clientIp(req("2.2.2.2"), "5"), "2.2.2.2");
});
