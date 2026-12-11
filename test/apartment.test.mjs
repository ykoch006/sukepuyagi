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
