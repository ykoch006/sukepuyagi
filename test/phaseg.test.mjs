import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";
import { client, seedAccount, startServer, tempDb } from "./helpers.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// two people at the table by the stairs (seats 4 and 5) playing tavli
async function game(t, env = {}) {
  const srv = await startServer(t, { DB_PATH: tempDb(t), ...env });
  const a = client(srv.url);
  const aw = await a.hello();
  const b = client(srv.url);
  const bw = await b.hello();
  a.send({ t: "seat", seat: 4 });
  b.send({ t: "seat", seat: 5 });
  await a.next("seat", (m) => m.id === bw.id && m.seat === 5);
  a.send({ t: "tavli", a: "join" });
  await b.next("tavli", (m) => m.players.length === 1);
  b.send({ t: "tavli", a: "join" });
  await b.next("tavli", (m) => !!m.game);
  return { srv, a, b, aw, bw };
}

test("a dropped connection mid-game keeps its seat and side; only its own key gets them back", async (t) => {
  const { srv, a, b, aw } = await game(t);
  assert.equal(typeof aw.resume, "string");
  a.ws.terminate();
  const note = await b.next("tavli", (m) => /lost the connection/.test(m.note));
  assert.equal(note.game.winner, null);
  // someone else, with a made-up key: no seat, and the held seat is refused
  const c = client(srv.url);
  const cw = await c.hello({ resume: "not-the-key" });
  c.send({ t: "seat", seat: 4 });
  await c.next("deny", (m) => m.seat === 4);
  // the same browser, with its key: the seat and the side come back
  const a2 = client(srv.url);
  const a2w = await a2.hello({ resume: aw.resume });
  await a2.next("seat", (m) => m.id === a2w.id && m.seat === 4);
  const back = await b.next("tavli", (m) => m.players.some((p) => p?.id === a2w.id));
  assert.equal(back.note, "");
  assert.ok(!back.players.some((p) => p?.id === aw.id || p?.id === cw.id));
  // and the game goes on: the key was used up
  const a3 = client(srv.url);
  await a3.hello({ resume: aw.resume });
  await wait(150);
  assert.ok(!a3.got.some((m) => m.t === "seat" && m.seat === 4));
});

test("not back in time: the game goes to whoever stayed", async (t) => {
  const { a, b } = await game(t, { RESUME_MS: "300" });
  a.ws.terminate();
  await b.next("tavli", (m) => /lost the connection/.test(m.note));
  const end = await b.next("tavli", (m) => /left the game/.test(m.note));
  assert.notEqual(end.game.winner, null);
});

test("voice: setup passes only between people at the same table who both turned it on, never blocked ones", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "6000001");
  const two = await seedAccount(db, "6000002");
  const three = await seedAccount(db, "6000003");
  const s = await openStore(db);
  await s.block(three.id, one.id);
  s.close();
  const srv = await startServer(t, { DB_PATH: db });
  const [a, b, c, d] = [client(srv.url), client(srv.url), client(srv.url), client(srv.url)];
  const aw = await a.hello({ token: one.token });
  const bw = await b.hello({ token: two.token });
  const cw = await c.hello({ token: three.token });
  const dw = await d.hello();
  // a, b and c at the table by the stairs (c blocked a), d at a table for two
  a.send({ t: "seat", seat: 4 });
  b.send({ t: "seat", seat: 5 });
  c.send({ t: "seat", seat: 6 });
  d.send({ t: "seat", seat: 0 });
  await a.next("seat", (m) => m.id === dw.id);
  for (const x of [a, b, c, d]) x.send({ t: "voice", on: true });
  await wait(300);
  const last = (x) => x.got.filter((m) => m.t === "voices").at(-1).ids.sort();
  assert.deepEqual(last(a), [bw.id]);
  assert.deepEqual(last(b), [aw.id, cw.id].sort());
  assert.deepEqual(last(c), [bw.id]);
  assert.deepEqual(last(d), []);
  // a's setup reaches b, cleaned; not c (blocked) nor d (another table)
  a.send({ t: "rtc", to: bw.id, data: { sdp: { type: "offer", sdp: "v=0", extra: 1 }, junk: true } });
  a.send({ t: "rtc", to: cw.id, data: { sdp: { type: "offer", sdp: "v=0" } } });
  a.send({ t: "rtc", to: dw.id, data: { ice: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 } } });
  const got = await b.next("rtc");
  assert.equal(got.from, aw.id);
  assert.deepEqual(got.data, { sdp: { type: "offer", sdp: "v=0" } });
  // b turns voice off: no one's left for a, and b gets nothing more
  b.send({ t: "voice", on: false });
  await a.next("voices", (m) => m.ids.length === 0);
  c.send({ t: "rtc", to: bw.id, data: { sdp: { type: "offer", sdp: "v=0" } } });
  await wait(200);
  assert.ok(!c.got.some((m) => m.t === "rtc"));
  assert.ok(!d.got.some((m) => m.t === "rtc"));
  assert.equal(b.got.filter((m) => m.t === "rtc").length, 1);
});

test("an invitation link finds a free seat at that table, and refuses made-up tables", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  await a.hello();
  a.send({ t: "sitat", table: "table by the stairs" });
  const m = await a.next("joinseat");
  assert.ok([4, 5].includes(m.seat));
  a.send({ t: "sitat", table: "the roof" });
  await wait(150);
  assert.equal(a.got.filter((x) => x.t === "joinseat").length, 1);
});

test("a blip: others keep the figure and just relabel it; gone for good only after a while", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t), LINGER_MS: "400" });
  const a = client(srv.url);
  const aw = await a.hello();
  const b = client(srv.url);
  await b.hello();
  a.send({ t: "seat", seat: 2 });
  await b.next("seat", (m) => m.id === aw.id && m.seat === 2);
  a.ws.terminate();
  await wait(150);
  assert.ok(!b.got.some((m) => m.t === "leave"));
  // a newcomer still sees them, in their seat
  const c = client(srv.url);
  const cw = await c.hello();
  assert.ok(cw.peers.some((p) => p.id === aw.id && p.seat === 2));
  const a2 = client(srv.url);
  const a2w = await a2.hello({ resume: aw.resume });
  const renew = await b.next("renew");
  assert.deepEqual([renew.from, renew.to], [aw.id, a2w.id]);
  await a2.next("seat", (m) => m.id === a2w.id && m.seat === 2);
  assert.ok(!b.got.some((m) => (m.t === "join" && m.id === a2w.id) || m.t === "leave"));
  // and someone who doesn't come back leaves once the wait is over
  a2.ws.terminate();
  const left = await b.next("leave", () => true, 2000);
  assert.equal(left.id, a2w.id);
});

test("a burst of messages is dropped, not disconnected", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  await a.hello();
  for (let i = 0; i < 40; i++) a.send({ t: "tavli", a: "leave" });
  await wait(300);
  assert.equal(a.ws.readyState, a.ws.OPEN);
  // a real flood still is
  for (let i = 0; i < 200; i++) a.send({ t: "tavli", a: "leave" });
  assert.equal(await a.closed, 1008);
});

test("a reload that beats the old connection's close takes over from it", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  const aw = await a.hello();
  const b = client(srv.url);
  await b.hello();
  const a2 = client(srv.url);
  const a2w = await a2.hello({ resume: aw.resume });
  assert.equal(await a.closed, 4005);
  const renew = await b.next("renew");
  assert.deepEqual([renew.from, renew.to], [aw.id, a2w.id]);
  await wait(150);
  assert.ok(!b.got.some((m) => m.t === "join" || m.t === "leave"));
});

test("walking positions say which floor you're on, and anything but the gallery is the main floor", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const [a, b] = [client(srv.url), client(srv.url)];
  const aw = await a.hello();
  await b.hello();
  a.send({ t: "pos", x: -5, z: 0.5, yaw: 1, l: 1 });
  assert.equal((await b.next("pos", (m) => m.id === aw.id)).l, 1);
  a.send({ t: "pos", x: -5, z: 0.6, yaw: 1, l: 7 });
  assert.equal((await b.next("pos", (m) => m.id === aw.id && m.z === 0.6)).l, 0);
  a.send({ t: "pos", x: -5, z: 0.7, yaw: 1 });
  assert.equal((await b.next("pos", (m) => m.id === aw.id && m.z === 0.7)).l, 0);
});
