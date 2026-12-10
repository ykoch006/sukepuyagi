# the regulars update: assessment and plan

This is the working plan for the update that gives the café accounts, familiar
faces and quiet ways to be around each other. It was written after reading the
whole codebase as of `main` at `6f8d339`. Where this file and the code
disagree, the code wins. The status column in each phase's criteria says what
is actually built and tested.

## what's there today

**Client** (vite + typescript + three.js, about 10k lines). `src/main.ts` wires
the HUD: the laptop (music, timer, look, games), chat, name tags, the drinks
menu, the pegboard, notebooks, records and the mural. `src/net.ts` is the only
code that talks to the server.

**Server** (`server/server.mjs`, a single file using `ws` and `node:http`). It
holds all of its state in memory: people, seats, chat history, the music
queue, tavli boards, notebook pages, pegboard notes and the mural. Nothing
survives a restart. It also serves `dist/`.

**Identity.** Connection ids are integers the server hands out, so a client
can't claim to be someone else. But nothing lasts beyond a connection.
A name is any cleaned string. Two people can share a name.

**Persistence.** Everything is in `localStorage`: look (`sukepuyagi.look`),
name, laptop kit, aura balance and owned specials (`sukepuyagi.aura`), visit
counts for titles (`sukepuyagi.visits`), sound mix, music mode and the private
mural. Aura, owned specials and the title are fully under the client's
control. The server passes `look.specials` and `look.title` on to everyone
without checking them.

**Deployment** (`render.yaml`). There are two services: a static site, and the
node server on Render's free plan. The free plan sleeps when idle and has an
ephemeral filesystem. The site and the server are on different origins.

**Protocol.** JSON messages over one socket. There is a token bucket per
connection, separate buckets for walking positions, notebook ink and mural
paint, a 2 KB message cap, 4 connections per address and 40 per room. Looks
are checked field by field, and names and chat are cleaned.

### weaknesses found in the protocol review

| # | issue | severity | where it's handled |
|---|---|---|---|
| 1 | no `Origin` check on the websocket upgrade: any page can open a socket to the café | medium (there are no cookies, so no ambient authority, but it makes drive-by flooding easy) | phase A: `SITE_URL` allowlist |
| 2 | `x-forwarded-for` is trusted as-is, so the per-address limit can be dodged by sending the header | medium | phase A: `TRUST_PROXY_HOPS` picks the hop the proxy added |
| 3 | `look.specials` and `look.title` are taken from the client | low now; it would break the economy | phase A: specials checked against what the server says you own, titles set by the server, guests' specials and titles not passed on |
| 4 | aura is in `localStorage` and can be edited | by design until now | phase A: server-side aura for accounts |
| 5 | no block or mute: anyone can talk at you or sit by you | high before the community grows | phase B |
| 6 | pegboard notes, notebook pages and the mural can be filled by one person (only per-connection limits, which reset on reconnect) | medium | phase B: per-account and per-address limits, admin removal |
| 7 | `act` and `pos` reach everyone, including people who'd want to be hidden | none yet; it matters for ghost mode | phase B: every broadcast goes through one visibility filter |
| 8 | YouTube search costs API quota, limited per connection only | low | phase B: per-address budget |

## architecture

### persistence: SQLite through libSQL, locally or on Turso

`server/store.mjs` uses the libSQL client (`@libsql/client`). The same code
talks to two kinds of database:

- **a local file** (`DB_PATH`, default `data/sukepuyagi.db`). Used for
  development, the tests, and any host with a persistent disk.
- **a hosted Turso database** (`DATABASE_URL=libsql://…` plus
  `DATABASE_AUTH_TOKEN`). This is the free way to keep accounts while the
  server runs on Render's free plan. That plan has no persistent disk, so a
  local file there is wiped on every deploy and every time the service sleeps
  and wakes.

When this was written (December 2026), Turso's free tier allowed about 5 GB of
storage, 500M rows read and 10M rows written a month. The café's worst case is
40 people seated all day, every day, which comes to about 1.7M writes a month.
Turso has announced it's joining Supabase, so check the terms. Moving off it is
cheap: the data is ordinary SQLite (`turso db shell … .dump`), and `DB_PATH`
runs the same code on a file.

Every query is async. Purchases and the carry-over each run in a single write
transaction, guarded by conditional updates (`balance >= price`,
`migrated_at is null`), so parallel requests can't spend the same aura twice or
claim twice. Tests cover both. A local file or `:memory:` has only one
connection, and libSQL fails rather than waits if anything else touches it
during a transaction. So locally, store calls take turns. On the server, each
connection's messages are handled one at a time, in order.

Tables. "Private" means only the server and the account holder ever see it:

| table | holds | visibility |
|---|---|---|
| `accounts` | id (random), discord id, role, created, migrated, banned until | private |
| `sessions` | sha-256 of the token, account, created, seen, expires | private, never sent |
| `profiles` | public id (random, not the discord id), name, look, bio, activity, interests, languages, show-time flag | public fields, empty by default |
| `prefs` | json of privacy and other settings | private |
| `wallets` | balance, total earned, minutes here, days here, last day | private (the title derived from it is public) |
| `owned` | account, item, when | private (what you wear is public) |
| `ledger` | purchases, carry-overs, admin changes (not per-minute earnings) | private, for audits |

### authentication: discord oauth, a token in the browser

The site and the server are on different origins. Cross-site cookies are
blocked more and more (Safari now, Chrome partly), so the session can't be a
cookie on the server's domain. The flow is:

1. "sign in with discord" goes to `GET /auth/discord?to=<site origin>` on the
   server. `to` has to be an allowed origin. The server makes a random
   `state`, keeps it for 10 minutes, sets it in an `HttpOnly; SameSite=Lax`
   cookie on its own domain (this blocks login CSRF), and redirects to
   discord with `scope=identify` only. No email, no guilds.
2. Discord sends the browser back to `/auth/discord/callback`. The server
   checks that the `state` is known, unexpired and matches the cookie. It
   exchanges the code, reads the discord user id, then throws away discord's
   access token. It finds or creates the account, makes a **one-time login
   code** (single use, 2 minutes), and redirects to `<site>/#signin=<code>`.
   A fragment never goes to any server or into a referrer.
3. The page takes the code out of the address bar at once, and sends it in its
   `hello`. The server swaps it for a **session token**: 32 random bytes. Only
   its sha-256 is stored. It lasts 60 days, and "seen" is updated at most once
   a day.
4. The token sits in `localStorage` and goes in every `hello`. The trade-off
   is that any script running in the page could read it. All of the café's
   own code is bundled. The exception is **youtube's `iframe_api` script**,
   which `src/music/youtube.ts` loads into the page the first time a youtube
   song plays. Phase B should drive the embed with its `postMessage`
   protocol instead, and add a content security policy. Until then, a
   compromised youtube script could take a session. A session can only reach
   that person's look, name and aura, and it can be revoked with "sign out
   everywhere".

One account has one live connection. If you sign in on another tab or device,
the older connection gets `elsewhere` and closes with code 4001. That client
stops reconnecting and offers "use the café here". This is what stops two
earning sessions, two presences and duplicate seats.

Without `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` the server says
sign-in is off, and the client hides the button. The guest café is unchanged.

### guests and upgrading

Guests stay exactly as now: a look, a name and local aura in the browser, with
nothing on the server beyond their connection.

The first time a browser signs in to a **new** account, the account takes that
browser's look and name. Your customisation carries over, so nothing is
lost. An **existing** account keeps its own look and name, and the browser
switches to them.

#### migration policy for local aura, specials and titles

Local values can be edited, so they're never trusted outright. Each account
can take one carry-over, the first time it signs in:

- **value claimed** = local balance + list price of locally owned specials,
  capped at **300 aura** (five hours of sitting).
- Owned specials come across first, cheapest first, as long as they fit under
  the cap. Any of the cap that's left becomes balance. Specials that don't
  fit stay local, and you can buy them again.
- **visit history**: days are capped at **5** and minutes at **300**. That's
  enough to keep "visitor" or "regular", but not the higher titles. Those have
  to be earned on the server.
- An account claims once (`accounts.migrated_at`). The browser remembers which
  account it gave to and doesn't offer again. Someone can get past that check
  by editing the browser, but each discord account is still capped at 300.
- Local progress isn't wiped. If you sign out, your guest café is as you left it.

### server-authoritative aura

- **Rate:** 1 aura a minute while seated, unchanged. A minute only counts while
  the connection is alive, which means a message or pong arrived in the last
  65 seconds. The server pings every 30 seconds. Browsers answer pings at the
  protocol level, even from a throttled background tab, so working in another
  app counts.
- A seated connection collects milliseconds, and whole minutes become aura.
  The remainder stays in memory, so a restart loses less than a minute. A
  sleeping laptop stops answering pings, its socket is dropped within a minute,
  and it stops earning.
- **Writes:** one small transaction per tick, covering only the accounts that
  crossed a whole minute. That's about one row update a minute per seated
  person. Presence minutes and days for titles are counted the same way.
- **Purchases:** `{t:"buy", item}`. The prices are in `shared/aura.json`,
  which both sides read, but only the server's copy decides. The server checks
  the item exists, isn't already owned and is affordable, then deducts and
  records it in one transaction. The reply is the new wallet.
- **Equipped:** `look.specials` is filtered against `owned` for accounts.
  Guests' specials and titles are stripped from what others receive, because
  nobody can check them. A guest still sees their own pieces on themselves.
- **Titles:** worked out on the server from the same ladder (`shared/aura.json`)
  and set on the account's broadcast look.
- No streaks, no leaderboards, no loot boxes, no daily login bonus.

## risks and dependencies

| risk | mitigation |
|---|---|
| free hosting wipes the server's own disk | hosted turso database (free tier); a local file elsewhere |
| turso's free tier changes, or turso goes away (it's joining supabase) | plain sqlite underneath: dump it and point `DB_PATH` at a file, or another libsql host |
| a discord app has to be registered, with redirect URLs | documented in README; sign-in stays hidden until configured |
| one new dependency (`@libsql/client`) | it's turso's own client, and store.mjs is the only file that uses it |
| token in localStorage could be read by script in the page | chat and names go in with `textContent`. youtube's `iframe_api` is the one outside script: replacing it with `postMessage` and adding a CSP is a phase B task |
| one connection per account could fight between two tabs | the losing tab stops reconnecting and waits for you to click |
| ghost mode needs every broadcast audited | phase B routes every send through one `canSee(a, b)` |
| more server state means more memory over hours | maps are capped (login codes, oauth states) and swept every minute |
| the client already does a lot in `main.ts` | new client code goes in `src/account.ts`, not into main |

## phases and acceptance criteria

Status: ✅ built and covered by automated tests · 🟡 built, needs manual or
external checks · ⬜ not started.

### phase A — identity and persistence

| criterion | status |
|---|---|
| a database file is created with the tables above; foreign keys cascade on account delete | ✅ |
| `/auth/discord` refuses a `to` that isn't an allowed origin | ✅ |
| the callback refuses a missing, unknown, expired or cookie-mismatched `state` | ✅ |
| login codes work once and expire after 2 minutes | ✅ |
| only the token's hash is stored; an expired or deleted session is refused, and the client is told to forget it | ✅ |
| a guest's hello works exactly as before | ✅ |
| a new account takes the browser's look and name; an existing one keeps its own | ✅ |
| a second connection for the same account closes the first with 4001 | ✅ |
| carry-over is capped at 300 aura, 5 days and 300 minutes, specials go cheapest first, and it happens once | ✅ |
| purchases are checked and atomic: unknown, owned and unaffordable items are refused | ✅ |
| specials outside what you own are dropped from account looks; guests' specials and title aren't broadcast | ✅ |
| a seated, live connection earns 1 a minute; a standing or dead one doesn't; one account never earns twice | ✅ |
| sign out (this device, or everywhere) and delete account work, and leave you a guest | ✅ |
| the websocket refuses origins outside `SITE_URL` when it's set | ✅ |
| the real discord round trip | 🟡 needs a discord app and keys |
| balances survive a restart | ✅ restart test on a database file. 🟡 against a real turso database: needs an account and a token |
| the "account" tab in the look panel: sign in, sign out, delete, balance from the server | 🟡 checked in the browser without discord configured |

### phase B — privacy and moderation

| criterion | status |
|---|---|
| availability (open, focusing, away) and a free-text activity, set by hand, never inferred from the keyboard or tab focus | ⬜ |
| focusing people get no seat requests, friend requests or waves that make a sound | ⬜ |
| ghost mode on the server: hidden from `welcome`, `join`, `pos`, `seat`, `act`, `said`, `look`, `name`, counts, skip-vote totals and friend presence; your seat is given up; you can sit anywhere privately; aura keeps earning; on the way back the seat is checked again | ⬜ |
| block: the blocked person can't wave, request, message or sit at a table you're at, and neither of you sees the other's chat; mute: you stop seeing them, they don't know | ⬜ |
| report: a reason and an optional line, kept for an admin, capped per account per day | ⬜ |
| admin: list reports, remove a note, mural strokes or a notebook page, time out or ban an account (role in the database, no web console) | ⬜ |
| per-account limits on notes, ink, paint, queueing and searches that survive reconnects | ⬜ |
| retention: reports 180 days, the ledger 1 year, sessions on expiry, encounters as the user chooses; a deleted account goes at once | ⬜ (ledger and sessions sweep already built) |
| no outside script in the page: youtube driven over `postMessage` instead of `iframe_api`; a content security policy | ⬜ |

### phase C — regulars

| criterion | status |
|---|---|
| friend requests: send, accept, decline, cancel, remove; can be turned off; no counts shown to anyone | ⬜ |
| friend presence only for friends, only if they allow it, never for ghosts | ⬜ |
| join a friend's room, or ask for a seat at their table | ⬜ |
| encounters counted per pair (time spent at the same table), first met date shown only to you, off switch and clear history | ⬜ |
| profile card on clicking someone: preview, name, bio, activity, interests, languages, title, time here (if shared), wave, friend, block, mute, report | ⬜ |
| the "regulars" laptop app: friends, familiar faces, requests, privacy settings | ⬜ |

### phase D — natural interactions

| criterion | status |
|---|---|
| wave, nod, smile, raise cup: procedural, short, one every few seconds per person, sent only to people who can see you | ⬜ |
| "join me" welcome flag on your table; asking to join an occupied table; accept and decline | ⬜ |
| extra chairs where the room has space; translucent overflow sitters where it doesn't | ⬜ |
| seating invitations can be turned off | ⬜ |

### phase E — validation

| criterion | status |
|---|---|
| multi-client tests for every new message type | grows with each phase |
| restart and persistence tests | ✅ for phase A |
| ghost mode leak test: a hidden user's id never appears in any frame another client receives | ⬜ |
| aura manipulation tests (forged buys, forged looks, replayed claims, parallel connections) | ✅ for phase A |
| mobile and desktop pass in the browser | 🟡 manual |
| low-power mode with a frame-rate cap | ⬜ |
| several-hour background run: memory, listeners, sockets | 🟡 manual |
