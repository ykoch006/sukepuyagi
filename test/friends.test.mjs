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

test("familiar faces: minutes together, not friends, not blocked", async () => {
  const s = await openStore(":memory:");
  const [a, b, c] = await Promise.all(["5", "6", "7"].map(async (d) => (await s.accountForDiscord(d)).id));
  for (let i = 0; i < 25; i++) await s.together([[a, b], [a, c]]);
  assert.deepEqual((await s.familiar(a)).map((f) => f.minutes), [25, 25]);
  assert.equal((await s.familiar(a, { minMinutes: 30 })).length, 0);
  await s.befriend(a, b);
  await s.block(c, a);
  assert.deepEqual(await s.familiar(a), [], "a friend request or a block takes them off");
  s.close();
});

test("server: join a friend's table, or ask first", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "4000011");
  const two = await seedAccount(db, "4000012");
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token, name: "ana" });
  const b = client(srv.url);
  const wb = await b.hello({ token: two.token, name: "bo" });
  a.send({ t: "friend", a: "ask", peer: wb.id });
  const ana = (await b.next("friends", (m) => m.friends[0]?.state === "in")).friends[0];
  b.send({ t: "friend", a: "ask", publicId: ana.publicId });
  const bo = (await a.next("friends", (m) => m.friends[0]?.state === "friend")).friends[0];
  // bo isn't sitting: nothing to join
  a.send({ t: "friend", a: "join", publicId: bo.publicId });
  assert.equal((await a.next("friendno")).why, "notseated");
  b.send({ t: "seat", seat: 4 });
  await a.next("friends", (m) => m.friends[0]?.where === "table by the stairs");
  a.send({ t: "friend", a: "join", publicId: bo.publicId });
  assert.deepEqual(await a.next("joinseat").then((m) => [m.seat, m.table]), [5, "table by the stairs"]);
  // asking first: bo hears it, says yes, ana gets the seat
  a.send({ t: "friend", a: "knock", publicId: bo.publicId });
  const k = await b.next("knock");
  assert.equal(k.name, "ana");
  a.send({ t: "friend", a: "knock", publicId: bo.publicId });
  assert.equal((await a.next("friendno", (m) => m.why === "knocked")).why, "knocked");
  b.send({ t: "friend", a: "welcome", publicId: k.publicId });
  assert.equal((await a.next("joinseat", (m) => m.by === "bo")).seat, 5);
  // an answer nobody asked for does nothing; invisible friends can't be joined
  b.send({ t: "friend", a: "welcome", publicId: k.publicId });
  b.send({ t: "status", avail: "invisible", text: "" });
  await a.next("friends", (m) => m.friends[0]?.online === false);
  a.send({ t: "friend", a: "join", publicId: bo.publicId });
  assert.equal((await a.next("friendno", (m) => m.why === "notseated")).why, "notseated");
  a.close();
  b.close();
});
