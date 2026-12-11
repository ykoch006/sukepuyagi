// a real café server in a child process, on its own database file, and
// clients that talk to it the way a browser would
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { openStore } from "../server/store.mjs";

const SERVER = fileURLToPath(new URL("../server/server.mjs", import.meta.url));

// libsql lets go of a file only once its client is garbage collected
// (windows won't delete a file that's still open), so collect first and
// treat removal as best effort: it's the temp folder either way
export function removeDir(dir) {
  globalThis.gc?.();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {}
}

// servers still running; a temp database waits for them before it's removed
// (windows won't delete a file a process still has open)
const running = new Set();

export function tempDb(t) {
  const dir = mkdtempSync(join(tmpdir(), "suke-"));
  t.after(async () => {
    await Promise.all([...running].map((stop) => stop()));
    removeDir(dir);
  });
  return join(dir, "cafe.db");
}

// never anything real: a test server gets no database, sign-in or youtube
// credentials from the environment it runs in, only what the test gives it
const REAL = ["DATABASE_URL", "DATABASE_AUTH_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "YOUTUBE_API", "YOUTUBE_API_KEY", "SITE_URL", "PUBLIC_URL"];
const testEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !REAL.includes(k)));
export async function startServer(t, env = {}) {
  const child = spawn(process.execPath, [SERVER], { env: { ...testEnv(), PORT: "0", AURA_MINUTE_MS: "60000", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  child.stderr.on("data", (d) => (err += d));
  const port = await new Promise((resolve, reject) => {
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
      const m = /localhost:(\d+)/.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.on("exit", (code) => reject(new Error(`server exited ${code}: ${err}`)));
  });
  const exited = new Promise((r) => child.once("exit", r));
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    return exited;
  };
  running.add(stop);
  exited.then(() => running.delete(stop));
  t.after(stop);
  return { port, stop, url: `ws://127.0.0.1:${port}/ws`, http: `http://127.0.0.1:${port}` };
}

export const LOOK = { skin: "#ecd2be", hair: "#0c0c11", coat: "#1c2130", face: "calm" };

// a client: every message it gets is kept, and next() waits for one of a kind
export function client(url, { origin } = {}) {
  const ws = new WebSocket(url, origin ? { origin } : {});
  const got = [];
  const waiters = [];
  ws.on("message", (data) => {
    const m = JSON.parse(String(data));
    got.push(m);
    for (const w of [...waiters]) if (w.test(m)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(m);
    }
  });
  const closed = new Promise((r) => ws.on("close", (code) => r(code)));
  const opened = new Promise((resolve, reject) => {
    ws.on("open", resolve);
    ws.on("error", reject);
  });
  const c = {
    ws,
    got,
    closed,
    opened,
    send: (m) => ws.send(JSON.stringify(m)),
    // the next message matching t (and pred), including ones already in
    next(t, pred = () => true, ms = 4000) {
      const test = (m) => m.t === t && pred(m);
      const have = got.find((m) => test(m) && !m.__seen);
      if (have) {
        have.__seen = true;
        return Promise.resolve(have);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no ${t} within ${ms}ms; got ${got.map((m) => m.t).join(",")}`)), ms);
        waiters.push({
          test,
          resolve: (m) => {
            m.__seen = true;
            clearTimeout(timer);
            resolve(m);
          },
        });
      });
    },
    async hello(extra = {}) {
      await opened;
      c.send({ t: "hello", look: LOOK, name: "test person", ...extra });
      return c.next("welcome");
    },
    close: () => ws.close(),
  };
  return c;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// an account with a session, made straight in the database
export async function seedAccount(path, discordId, { aura = 0, owned = [] } = {}) {
  const s = await openStore(path);
  const { id } = await s.accountForDiscord(discordId);
  const token = await s.createSession(id);
  if (aura) await s.credit([{ id, aura, minutes: 0 }]);
  for (const item of owned) await s.db.execute({ sql: "insert into owned (account_id, item, at) values (?, ?, ?)", args: [id, item, Date.now()] });
  s.close();
  return { id, token };
}

export const withStore = async (path, fn) => {
  const s = await openStore(path);
  try {
    return await fn(s);
  } finally {
    s.close();
  }
};
