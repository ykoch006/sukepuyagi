import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";

test("friends: ask, accept, remove, block", async () => {
  const s = await openStore(":memory:");
  const [a, b, c] = await Promise.all(["1", "2", "3"].map(async (d) => (await s.accountForDiscord(d)).id));
  assert.equal(await s.befriend(a, a), "no");
  assert.equal(await s.befriend(a, b), "out");
  assert.equal(await s.befriend(a, b), "out", "asking twice changes nothing");
  assert.deepEqual((await s.friends(b)).map((f) => f.state), ["in"]);
  assert.equal(await s.befriend(b, a), "friend");
  assert.deepEqual((await s.friends(a)).map((f) => f.state), ["friend"]);
  await s.unfriend(a, b);
  assert.deepEqual(await s.friends(a), []);
  assert.deepEqual(await s.friends(b), []);
  // c blocks a: a's request is gone and a can't ask again
  await s.befriend(a, c);
  await s.block(c, a);
  assert.deepEqual(await s.friends(a), []);
  assert.equal(await s.befriend(a, c), "no");
  assert.equal(await s.blocked(a, c), true);
  assert.equal(await s.blocked(c, a), true);
  await s.unblock(c, a);
  assert.equal(await s.blocked(a, c), false);
  // deleting an account takes its rows on other accounts too
  await s.befriend(a, b);
  await s.deleteAccount(a);
  assert.deepEqual(await s.friends(b), []);
  assert.equal(await s.accountByPublicId("nope"), null);
  s.close();
});

import { client, seedAccount, startServer, tempDb } from "./helpers.mjs";

test("server: friends by socket, statuses for friends only, ghost mode, block", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "4000001");
  const two = await seedAccount(db, "4000002");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  const wa = await a.hello({ token: one.token, name: "ana" });
  const b = client(srv.url);
  const wb = await b.hello({ token: two.token, name: "bo" });
  const guest = client(srv.url);
  const wg = await guest.hello();
  // guests can't, and can't be asked
  guest.send({ t: "friend", a: "ask", peer: wa.id });
  assert.equal((await guest.next("friendno")).why, "signin");
  a.send({ t: "friend", a: "ask", peer: wg.id });
  assert.equal((await a.next("friendno")).why, "guest");
  // ana asks bo (by who bo is in the room); bo sees it and accepts by public id
  a.send({ t: "friend", a: "ask", peer: wb.id });
  const asked = await b.next("friends", (m) => m.friends.some((f) => f.state === "in"));
  const ana = asked.friends[0];
  assert.equal(ana.online, false, "not a friend yet: nothing shown");
  b.send({ t: "status", avail: "busy", text: "reading" });
  b.send({ t: "friend", a: "ask", publicId: ana.publicId });
  const seen = await a.next("friends", (m) => m.friends[0]?.state === "friend" && m.friends[0].text === "reading");
  assert.deepEqual([seen.friends[0].online, seen.friends[0].avail], [true, "busy"]);
  // ghost mode: bo shows as out, with no status
  b.send({ t: "status", avail: "invisible", text: "secret" });
  const ghost = await a.next("friends", (m) => m.friends[0]?.online === false);
  assert.equal(ghost.friends[0].text, "");
  // bo blocks ana: ana's list is empty, and asking again is refused
  b.send({ t: "friend", a: "block", publicId: ana.publicId });
  await a.next("friends", (m) => m.friends.length === 0);
  a.send({ t: "friend", a: "ask", peer: wb.id });
  assert.equal((await a.next("friendno")).why, "unavailable");
  for (const c of [a, b, guest]) c.close();
});
