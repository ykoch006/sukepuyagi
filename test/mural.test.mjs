import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.mjs";
import { client, LOOK, sleep, startServer, tempDb } from "./helpers.mjs";

const stroke = (g, k) => ({ g, k, b: 0, c: "#112233", w: 6, a: 100, s: 1, p: [10, 10, 40, 40] });
// a picture big enough to need several pieces
const PICTURE = "data:image/png;base64," + "A".repeat(70_000);
const sendPicture = (c, img, g = 9) => {
  const n = Math.ceil(img.length / 32_000);
  for (let i = 0; i < n; i++) c.send({ t: "paintimg", i, n, d: img.slice(i * 32_000, (i + 1) * 32_000), ...(i ? {} : { stroke: { g, k: 1, p: [0, 0, 1060, 590] } }) });
};

test("store: mural strokes go in and out by row", async () => {
  const s = await openStore(":memory:");
  await s.muralSave([[1, stroke(1, 1)], [2, stroke(2, 1)], [3, stroke(3, 1)]], []);
  await s.muralSave([], [2]);
  const rows = await s.muralStrokes();
  assert.deepEqual(rows.map((r) => r.n), [1, 3]);
  assert.equal(rows[1].stroke.g, 3);
  s.close();
});

test("the mural, a picture on it included, outlasts a restart", async (t) => {
  const db = tempDb(t);
  const one = await startServer(t, { DB_PATH: db });
  const a = client(one.url);
  await a.hello({ look: LOOK });
  a.send({ t: "paint", stroke: stroke(1, 1) });
  await a.next("paint");
  sendPicture(a, PICTURE);
  const pic = await a.next("paint", (m) => !!m.stroke.img);
  assert.equal(pic.stroke.img, PICTURE);
  assert.deepEqual(pic.stroke.p, [0, 0, 1060, 590]);
  // undo a gesture: it goes from the saved wall too
  a.send({ t: "paint", stroke: stroke(2, 2) });
  await a.next("paint", (m) => m.stroke.g === 2);
  a.send({ t: "unpaint", g: 2 });
  await a.next("unpaint");
  // saved every few seconds
  await sleep(3500);
  a.close();
  await one.stop();

  const two = await startServer(t, { DB_PATH: db });
  const b = client(two.url);
  await b.hello({ look: LOOK });
  const wall = await b.next("mural");
  assert.deepEqual(wall.strokes.map((s) => s.g), [1, 9]);
  assert.equal(wall.strokes[1].img, PICTURE);
  b.close();
});

test("pictures: pieces out of turn, bad data and plain strokes carrying one are refused", async (t) => {
  const srv = await startServer(t, { DB_PATH: tempDb(t) });
  const a = client(srv.url);
  await a.hello({ look: LOOK });
  // a plain stroke can't smuggle a picture in
  a.send({ t: "paint", stroke: { ...stroke(1, 1), img: "data:image/png;base64,AAAA" } });
  const plain = await a.next("paint");
  assert.equal(plain.stroke.img, undefined);
  // the second piece first: dropped
  a.send({ t: "paintimg", i: 1, n: 2, d: "AAAA" });
  // not a picture
  const b = client(srv.url);
  await b.hello({ look: LOOK });
  sendPicture(b, "data:text/html;base64,AAAA");
  await assert.rejects(a.next("paint", (m) => !!m.stroke.img, 800));
  a.close();
  b.close();
});
