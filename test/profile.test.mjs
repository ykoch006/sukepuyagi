import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";
import { cleanProfile, tags } from "../shared/profile.ts";
import { client, seedAccount, startServer, tempDb } from "./helpers.mjs";

test("profile: cleaned, tags short and unique", () => {
  const p = cleanProfile({ bio: " hi\u0000 there\n\n\n\nbye ", activity: "  studying   late ", interests: "Tea, tea, jazz ,, " + "x".repeat(40), languages: ["en", "ja", "de", "fr", "es", "it"], showTime: "yes" });
  assert.equal(p.bio, "hi there\n\nbye");
  assert.equal(p.activity, "studying late");
  assert.deepEqual(p.interests, ["tea", "jazz", "x".repeat(24)]);
  assert.equal(p.languages.length, 5);
  assert.equal(p.showTime, false);
  assert.deepEqual(tags(7, 3), []);
});

test("profiles: set your own, look others up by public id or here; blocks hide them", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "7000001");
  const two = await seedAccount(db, "7000002");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token, name: "ana" });
  const b = client(srv.url);
  const bw = await b.hello({ token: two.token, name: "bo" });
  const g = client(srv.url);
  const gw = await g.hello({ name: "guest" });

  a.send({ t: "profile", a: "set", bio: "night owl", activity: "reading", interests: ["tea", "jazz"], languages: "en, ja", showTime: false });
  const mine = await a.next("profile", (m) => m.mine);
  assert.equal(mine.bio, "night owl");
  assert.deepEqual(mine.languages, ["en", "ja"]);
  assert.equal(typeof mine.minutes, "number", "your own time always shows to you");

  // bo looks ana up by public id: no time, since she didn't say so
  b.send({ t: "profile", publicId: mine.publicId });
  const seen = await b.next("profile", (m) => m.publicId === mine.publicId);
  assert.equal(seen.name, "ana");
  assert.equal(seen.activity, "reading");
  assert.equal(seen.minutes, null);
  assert.equal(seen.mine, undefined);
  assert.ok(seen.look);

  // someone here by their connection id; a guest has only a name and look
  a.send({ t: "profile", peer: bw.id });
  const bo = await a.next("profile", (m) => m.peer === bw.id);
  assert.equal(bo.name, "bo");
  assert.equal(typeof bo.publicId, "string");
  a.send({ t: "profile", peer: gw.id });
  const guest = await a.next("profile", (m) => m.peer === gw.id);
  assert.equal(guest.guest, true);
  assert.equal(guest.bio, undefined);

  // guests can't set one
  g.send({ t: "profile", a: "set", bio: "x" });
  assert.equal((await g.next("profile", (m) => m.error)).error, "signin");

  // a block, either way, hides it
  const s = await openStore(db);
  await s.block(one.id, two.id);
  s.close();
  b.send({ t: "profile", publicId: mine.publicId });
  assert.equal((await b.next("profile", (m) => m.publicId === mine.publicId && m.missing)).missing, true);
});
