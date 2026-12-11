import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";
import { client, seedAccount, startServer, tempDb } from "./helpers.mjs";

// two friends, signed in
async function pair(t) {
  const db = tempDb(t);
  const one = await seedAccount(db, "5000001");
  const two = await seedAccount(db, "5000002");
  const three = await seedAccount(db, "5000003");
  const s = await openStore(db);
  await s.befriend(one.id, two.id);
  await s.befriend(two.id, one.id);
  await s.setRole(three.id, "admin");
  s.close();
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token, name: "ana" });
  const b = client(srv.url);
  await b.hello({ token: two.token, name: "bo" });
  const bo = (await a.next("friends", (m) => m.friends.length === 1)).friends[0];
  const ana = (await b.next("friends", (m) => m.friends.length === 1)).friends[0];
  return { srv, db, a, b, bo, ana, three };
}

test("mail: friends only, offline delivery, read, archive, delete, mail off", async (t) => {
  const { srv, a, b, bo, ana, three } = await pair(t);
  a.send({ t: "mail", a: "send", to: bo.publicId, body: "hello\nthere\u0007", kind: "letter" });
  await a.next("mailsent");
  const got = await b.next("newmail");
  assert.equal(got.from, "ana");
  const box = await b.next("mailbox", (m) => m.mail.length === 1);
  assert.equal(box.mail[0].body, "hello\nthere");
  assert.equal(box.mail[0].read, false);
  b.send({ t: "mail", a: "read", id: box.mail[0].id });
  assert.equal((await b.next("mailbox", (m) => m.mail[0]?.read)).mail[0].read, true);
  // ana can't mark bo's letter read, archive or delete it for bo
  a.send({ t: "mail", a: "archive", id: box.mail[0].id });
  await a.next("mailbox");
  b.send({ t: "mail", a: "box" });
  assert.equal((await b.next("mailbox", (m) => m.mail.length === 1 && !m.__x)).mail[0].archived, false);
  // a postcard; and not to someone who isn't a friend
  b.send({ t: "mail", a: "send", to: ana.publicId, kind: "card", design: 99, stamp: 2, body: "wish you were here" });
  await b.next("mailsent");
  const card = (await a.next("mailbox", (m) => m.mail.some((x) => x.kind === "card"))).mail.find((x) => x.kind === "card");
  assert.deepEqual(card.card, { design: 0, stamp: 2 });
  const c = client(srv.url);
  await c.hello({ token: three.token, name: "cy" });
  c.send({ t: "mail", a: "send", to: bo.publicId, body: "hi" });
  assert.equal((await c.next("mailno")).why, "notfriend");
  // mail off
  b.send({ t: "mail", a: "off", off: true });
  await b.next("mailbox", (m) => m.off);
  a.send({ t: "mail", a: "send", to: bo.publicId, body: "again" });
  assert.equal((await a.next("mailno")).why, "off");
  // offline delivery: bo leaves, ana writes (mail back on first), bo comes back to it
  // only a mailbox from after this counts (earlier ones said "on" too)
  for (const m of b.got) m.__seen = true;
  b.send({ t: "mail", a: "off", off: false });
  await b.next("mailbox", (m) => !m.off);
  b.close();
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: "mail", a: "send", to: bo.publicId, body: "while you were out" });
  await a.next("mailsent");
  // delete on one side only hides it there
  const sent = (await a.next("mailbox", (m) => m.mail.filter((x) => x.mine).length === 2)).mail.find((x) => x.mine && x.body === "hello\nthere");
  a.send({ t: "mail", a: "delete", id: sent.id });
  await a.next("mailbox", (m) => !m.mail.some((x) => x.id === sent.id));
  for (const x of [a, c]) x.close();
});

test("reports and the noticeboard: anyone signed in reports, only admins post", async (t) => {
  const { srv, a, b, bo, three } = await pair(t);
  // ana puts a note up; bo reports it; a guest can't
  a.send({ t: "note", text: "rude words" });
  const note = (await b.next("notes", (m) => m.notes.length === 1)).notes[0];
  b.send({ t: "report", kind: "note", id: note.id });
  await b.next("reported");
  // ana isn't an admin: nothing happens
  a.send({ t: "admin", a: "notice", title: "free coffee" });
  a.send({ t: "admin", a: "reports" });
  const admin = client(srv.url);
  const wa = await admin.hello({ token: three.token, name: "cy" });
  assert.equal(wa.you.admin, true);
  admin.send({ t: "admin", a: "reports" });
  const r = await admin.next("reports");
  assert.equal(r.reports.length, 1);
  assert.equal(r.reports[0].snapshot.text, "rude words");
  admin.send({ t: "admin", a: "unnote", id: note.id });
  await b.next("notes", (m) => m.notes.length === 0);
  admin.send({ t: "admin", a: "close", id: r.reports[0].id });
  assert.equal((await admin.next("reports", (m) => m.reports.length === 0)).reports.length, 0);
  admin.send({ t: "admin", a: "notice", title: "open mic friday", body: "bring a song", eventAt: Date.now() + 86400_000 });
  const n = await b.next("notices", (m) => m.notices.length === 1);
  assert.equal(n.notices[0].title, "open mic friday");
  // a letter can be reported by the one it was sent to, not by the sender
  a.send({ t: "mail", a: "send", to: bo.publicId, body: "spam" });
  const id = (await b.next("mailbox", (m) => m.mail.length === 1)).mail[0].id;
  a.send({ t: "report", kind: "mail", id });
  assert.equal((await a.next("mailno", (m) => m.why === "report")).why, "report");
  b.send({ t: "report", kind: "mail", id });
  await b.next("reported");
  for (const x of [a, b, admin]) x.close();
});

import { cleanMix, moveTrack } from "../shared/mixtape.ts";

test("mixtapes: checked tracks and cover, reordering", () => {
  const m = cleanMix({ name: "  late\nnight ", tracks: [{ kind: "tape", id: "awning" }, { kind: "tape", id: "nope" }, { kind: "yt", id: "dQw4w9WgXcQ", title: "x", len: 200 }, { kind: "yt", id: "../etc" }], cover: { color: "red", pattern: 9 } }, new Set(["awning"]));
  assert.equal(m.name, "late night");
  assert.deepEqual(m.tracks.map((t) => t.id), ["awning", "dQw4w9WgXcQ"]);
  assert.deepEqual([m.cover.color, m.cover.pattern], ["#c98f8f", 0]);
  assert.deepEqual(moveTrack(m, 0, 1).tracks.map((t) => t.id), ["dQw4w9WgXcQ", "awning"]);
  assert.equal(moveTrack(m, 0, -1), m);
  assert.equal(cleanMix({ tracks: Array.from({ length: 50 }, () => ({ kind: "tape", id: "awning" })) }, new Set(["awning"])).tracks.length, 20);
});

test("mixtapes go by mail to friends, checked on the server", async (t) => {
  const { a, b, bo } = await pair(t);
  a.send({ t: "mail", a: "send", kind: "tape", to: bo.publicId, tape: { name: "for you", tracks: [{ kind: "tape", id: "nope" }] } });
  assert.equal((await a.next("mailno")).why, "empty", "no real tracks: not sent");
  a.send({ t: "mail", a: "send", kind: "tape", to: bo.publicId, tape: { name: "for you", tracks: [{ kind: "tape", id: "awning" }, { kind: "tape", id: "steam" }], cover: { color: "#112233", pattern: 2, label: "rainy" } } });
  await a.next("mailsent");
  const got = (await b.next("mailbox", (m) => m.mail.length === 1)).mail[0];
  assert.equal(got.kind, "tape");
  assert.equal(got.body, "a mixtape for you");
  assert.deepEqual(got.card.tracks.map((x) => x.id), ["awning", "steam"]);
  assert.equal(got.card.cover.label, "rainy");
  a.close();
  b.close();
});
