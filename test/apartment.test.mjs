import test from "node:test";
import assert from "node:assert/strict";
import { client, seedAccount, startServer, tempDb } from "./helpers.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("apartment layouts: kept with the account, checked on the server", async (t) => {
  const db = tempDb(t);
  const one = await seedAccount(db, "8000001", { owned: ["furn-sofa"] });
  const srv = await startServer(t, { DB_PATH: db });
  const a = client(srv.url);
  await a.hello({ token: one.token });
  a.send({ t: "home", a: "get" });
  assert.equal((await a.next("home")).layout, null);
  a.send({
    t: "home",
    a: "save",
    layout: {
      wall: "plaster",
      floor: "lava",
      light: "neon",
      items: [
        { p: "bed", x: 0, z: 0, r: 0 },
        { p: "bed", x: 1, z: 1, r: 0 }, // overlaps the first
        { p: "sofa", x: 3, z: 5, r: 0 }, // owned
        { p: "neon", x: 5, z: 0, r: 0 }, // not owned
        { p: "rug", x: 0, z: 0, r: 0 }, // rugs go under things
        { p: "desk", x: 7, z: 0, r: 0 }, // off the edge
        { p: "desk", x: 7, z: 0, r: 1 }, // turned, it fits
        { p: "throne", x: 4, z: 4, r: 0 },
        { p: "chair", x: 4.5, z: 2, r: 0 },
      ],
    },
  });
  const saved = await a.next("home", (m) => m.saved);
  assert.deepEqual(saved.layout.items.map((i) => i.p), ["bed", "sofa", "rug", "desk"]);
  // real choices stay, made-up ones fall back to the first
  assert.deepEqual([saved.layout.wall, saved.layout.floor, saved.layout.light], ["plaster", "dark planks", "neon"]);
  // a guest has nothing kept on the server
  const g = client(srv.url);
  await g.hello();
  g.send({ t: "home", a: "save", layout: { items: [] } });
  assert.equal((await g.next("home")).guest, true);
  // and it's there next time
  a.close();
  const a2 = client(srv.url);
  await a2.hello({ token: one.token });
  a2.send({ t: "home", a: "get" });
  assert.equal((await a2.next("home")).layout.items.length, 4);
});

test("going home leaves the café's room: seat freed, hidden from others, no seats until back", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  const aw = await a.hello();
  const b = client(srv.url);
  await b.hello();
  a.send({ t: "seat", seat: 2 });
  await b.next("seat", (m) => m.id === aw.id && m.seat === 2);
  a.send({ t: "place", at: "home" });
  await b.next("seat", (m) => m.id === aw.id && m.seat === null);
  await b.next("leave", (m) => m.id === aw.id);
  a.send({ t: "seat", seat: 3 });
  await a.next("deny", (m) => m.seat === 3);
  // a newcomer doesn't see them
  const c = client(srv.url);
  const cw = await c.hello();
  assert.ok(!cw.peers.some((p) => p.id === aw.id));
  // coming back from home on a new connection doesn't show them either
  a.send({ t: "place", at: "cafe" });
  await b.next("join", (m) => m.id === aw.id);
  a.send({ t: "seat", seat: 3 });
  await b.next("seat", (m) => m.id === aw.id && m.seat === 3);
  const d = client(srv.url);
  const dw = await d.hello({ place: "home" });
  await wait(150);
  assert.ok(!b.got.some((m) => m.t === "join" && m.id === dw.id));
});

// three friends of ana's (bo, cy) and a stranger (di), all signed in
async function befriended(t) {
  const db = tempDb(t);
  const ids = await Promise.all(["8100001", "8100002", "8100003", "8100004"].map((d) => seedAccount(db, d)));
  const srv = await startServer(t, { DB_PATH: db });
  const names = ["ana", "bo", "cy", "di"];
  const cs = [];
  const welcome = [];
  for (let i = 0; i < 4; i++) {
    cs.push(client(srv.url));
    welcome.push(await cs[i].hello({ token: ids[i].token, name: names[i] }));
  }
  const [a, b, c] = cs;
  const pid = {};
  for (const i of [1, 2]) {
    a.send({ t: "friend", a: "ask", peer: welcome[i].id });
    const asked = await cs[i].next("friends", (m) => m.friends.some((f) => f.state === "in"));
    pid.ana = asked.friends[0].publicId;
    cs[i].send({ t: "friend", a: "ask", publicId: pid.ana });
  }
  const list = await a.next("friends", (m) => m.friends.filter((f) => f.state === "friend").length === 2);
  for (const f of list.friends) pid[f.name] = f.publicId;
  return { srv, cs, pid, welcome, ids };
}

test("visits: a closed door, the bell, letting in, the room's own talk and steps", async (t) => {
  const { cs, pid, welcome } = await befriended(t);
  const [a, b, c, d] = cs;
  a.send({ t: "place", at: "home" });
  // closed by default: nobody gets in, and friends don't see her home
  b.send({ t: "friend", a: "visit", publicId: pid.ana });
  assert.equal((await b.next("friendno")).why, "doorclosed");
  // a stranger can't even ring
  d.send({ t: "friend", a: "visit", publicId: pid.ana });
  assert.equal((await d.next("friendno")).why, "notfriend");
  a.send({ t: "door", door: "friends" });
  assert.equal((await a.next("door")).door, "friends");
  const shown = await b.next("friends", (m) => m.friends.some((f) => f.home === "friends"));
  assert.equal(shown.friends[0].where, null);
  // bo rings, ana lets him in
  b.send({ t: "friend", a: "visit", publicId: pid.ana });
  assert.equal((await b.next("homeok")).a, "rang");
  const bell = await a.next("doorbell");
  assert.equal(bell.name, "bo");
  a.send({ t: "friend", a: "letin", publicId: bell.publicId });
  const v = await b.next("visiting");
  assert.equal(v.host.name, "ana");
  assert.ok(Array.isArray(v.shelf.tapes));
  const folk = await a.next("homefolk", (m) => m.people.length === 2);
  assert.deepEqual(folk.people.map((p) => p.name).sort(), ["ana", "bo"]);
  // cy rings and is turned away
  c.send({ t: "friend", a: "visit", publicId: pid.ana });
  const bell2 = await a.next("doorbell");
  a.send({ t: "friend", a: "turnaway", publicId: bell2.publicId });
  assert.equal((await c.next("friendno", (m) => m.why === "notnow")).why, "notnow");
  // steps and talk stay in the room: cy, in the café, hears neither
  b.send({ t: "homepos", x: 1.5, z: 2, yaw: 0 });
  assert.equal((await a.next("homepos")).id, welcome[1].id);
  b.send({ t: "say", text: "nice room" });
  assert.equal((await a.next("said")).text, "nice room");
  await wait(400);
  assert.ok(!c.got.some((m) => (m.t === "said" && m.text === "nice room") || m.t === "homepos"));
  // ana goes back to the café: bo is sent out too
  a.send({ t: "place", at: "cafe" });
  assert.equal((await b.next("visitend")).why, "left");
  for (const x of cs) x.close();
});

test("visits: invited only, ghost mode, shutting the door, blocks", async (t) => {
  const { cs, pid } = await befriended(t);
  const [a, b, c] = cs;
  a.send({ t: "door", door: "invited" });
  await a.next("door");
  a.send({ t: "place", at: "home" });
  // not invited: no bell to ring
  b.send({ t: "friend", a: "visit", publicId: pid.ana });
  assert.equal((await b.next("friendno")).why, "invitedonly");
  // invited: straight in
  a.send({ t: "friend", a: "invite", publicId: pid.bo });
  assert.equal((await a.next("homeok")).a, "invited");
  assert.equal((await b.next("invited")).name, "ana");
  assert.ok((await b.next("friends", (m) => m.friends[0]?.invited)).friends[0].invited);
  b.send({ t: "friend", a: "visit", publicId: pid.ana });
  await b.next("visiting");
  // ghost mode: she isn't home to anyone, and nobody new gets in
  a.send({ t: "friend", a: "invite", publicId: pid.cy });
  await a.next("homeok");
  a.send({ t: "status", avail: "invisible", text: "" });
  await c.next("friends", (m) => m.friends[0]?.online === false && m.friends[0].home === null);
  c.send({ t: "friend", a: "visit", publicId: pid.ana });
  assert.equal((await c.next("friendno")).why, "nothome");
  a.send({ t: "status", avail: "around", text: "" });
  // shutting the door sends bo home
  a.send({ t: "door", door: "closed" });
  assert.equal((await b.next("visitend")).why, "closed");
  // and a block ends a visit too
  a.send({ t: "door", door: "invited" });
  await a.next("door", (m) => m.door === "invited");
  c.send({ t: "friend", a: "visit", publicId: pid.ana });
  await c.next("visiting");
  a.send({ t: "friend", a: "block", publicId: pid.cy });
  assert.equal((await c.next("visitend")).why, "closed");
  for (const x of cs) x.close();
});

test("visits: a guest's dropped connection walks back in; the host's lingers", async (t) => {
  const { srv, cs, pid, ids } = await befriended(t);
  const [a, b] = cs;
  a.send({ t: "door", door: "friends" });
  await a.next("door");
  a.send({ t: "place", at: "home" });
  b.send({ t: "friend", a: "visit", publicId: pid.ana });
  const bell = await a.next("doorbell");
  a.send({ t: "friend", a: "letin", publicId: bell.publicId });
  await b.next("visiting");
  // bo's connection drops; he comes back into the room without ringing
  const token = ids[1].token;
  for (const m of a.got) m.__seen = true;
  b.close();
  await b.closed;
  await a.next("homefolk", (m) => m.people.length === 1);
  const b2 = client(srv.url);
  await b2.hello({ token, name: "bo", place: "home", visit: pid.ana });
  assert.equal((await b2.next("visiting")).host.name, "ana");
  await a.next("homefolk", (m) => m.people.length === 2);
  for (const x of [a, b2, ...cs.slice(2)]) x.close();
});
