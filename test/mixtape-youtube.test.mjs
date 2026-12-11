import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { youtubeId } from "../src/laptop/os/musichub.ts";
import { client, startServer, tempDb } from "./helpers.mjs";

test("youtube links and ids", () => {
  const id = "dQw4w9WgXcQ";
  for (const s of [id, `https://www.youtube.com/watch?v=${id}&t=3`, `youtu.be/${id}?si=x`, `https://m.youtube.com/shorts/${id}`, `https://music.youtube.com/watch?v=${id}`, `https://www.youtube.com/embed/${id}`]) assert.equal(youtubeId(s), id, s);
  for (const s of ["", "lofi rain", "https://example.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/watch?v=short"]) assert.equal(youtubeId(s), null, s);
});

// a stand-in for youtube's api: one video that plays, one that doesn't embed
async function fakeYoutube(t) {
  const asked = [];
  const srv = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    asked.push(u.pathname);
    const items = (u.searchParams.get("id") ?? "").split(",").map((id) => ({ id, snippet: { title: `song ${id}`, channelTitle: "someone" }, contentDetails: { duration: "PT3M5S" }, status: { embeddable: id !== "noEmbed0000" } }));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(u.pathname.endsWith("/search") ? { items: [{ id: { videoId: "aaaaaaaaaaa" } }] } : { items }));
  });
  await new Promise((r) => srv.listen(0, r));
  t.after(() => srv.close());
  return { url: `http://127.0.0.1:${srv.address().port}`, asked };
}

test("a pasted link is looked up by id, and a mixtape's unseen song still queues", async (t) => {
  const yt = await fakeYoutube(t);
  const srv = await startServer(t, { DB_PATH: tempDb(t), YOUTUBE_API_KEY: "k", YOUTUBE_API: yt.url });
  const a = client(srv.url);
  await a.hello();
  a.send({ t: "video", id: "Abc_def-123" });
  const found = await a.next("found", (m) => m.q === "Abc_def-123");
  assert.deepEqual(found.items, [{ id: "Abc_def-123", title: "song Abc_def-123", channel: "someone", len: 185 }]);
  a.send({ t: "video", id: "noEmbed0000" });
  assert.deepEqual((await a.next("found", (m) => m.q === "noEmbed0000")).items, []);
  a.send({ t: "video", id: "not an id" });
  // the server's never seen this one (a restart since the mixtape was made)
  a.send({ t: "queue", kind: "yt", id: "Zzzzzzzzzzz" });
  const music = await a.next("music", (m) => m.now?.id === "Zzzzzzzzzzz" || m.queue?.some((s) => s.id === "Zzzzzzzzzzz"));
  assert.ok(music);
  assert.ok(!yt.asked.includes("/search"), "ids are looked up, not searched");
});
