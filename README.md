<div align="center">

<img src="docs/banner.svg" alt="sukepuyagi: a café where it's always night" width="100%">

<br>

**[☕ open the café](https://cafe.yukselkoc.com/)**

[![ci](https://github.com/ykoch006/sukepuyagi/actions/workflows/ci.yml/badge.svg)](https://github.com/ykoch006/sukepuyagi/actions/workflows/ci.yml)
![three.js](https://img.shields.io/badge/three.js-0.187-0b1020?logo=threedotjs&logoColor=white)
![typescript](https://img.shields.io/badge/typescript-5.9-0b1020?logo=typescript&logoColor=white)
![node](https://img.shields.io/badge/node-%E2%89%A522.18-0b1020?logo=nodedotjs&logoColor=white)

<sub>a virtual japanese café where it's always night. you sit down, get your own work done, and other people are around.</sub>

</div>

---

## 🏮 in the café

Click a free seat to sit, or walk with <kbd>w</kbd><kbd>a</kbd><kbd>s</kbd><kbd>d</kbd>.
Press <kbd>enter</kbd> to chat. Drag to look around and scroll to zoom. Sound is
top right.

Once you're seated, the laptop opens a small desktop: music, a pomodoro timer,
its own look, tavli and settings, in windows you can drag and stack, with
themes and a fullscreen view (<kbd>alt</kbd>+<kbd>f</kbd>). Settings also caps
the café's frame rate and has a low-power mode.

|   |   |
|---|---|
| 🪑 **sit anywhere** | seats, tables and table chat, with names and titles over heads |
| 💻 **the laptop** | notes, tasks, journal, calendar, mixtapes, regulars and tavli |
| 🎨 **the mural** | a shared wall everyone paints on, saved on the server |
| 🐈 **yuumi** | the café cat |
| 🌧️ **the night** | rain, a sky that is always night, and a low-res grainy look |

## 🌙 run it

```sh
npm install
npm run server   # the café server on :8787 (one public room)
npm run dev      # http://localhost:5173, passes /ws and /auth through to the server
npm test         # server tests: accounts, sign-in, aura, multi-client flows
npm run build
```

Without the server the café still works, just with nobody else in it, and it
keeps retrying in the background. To run the whole thing as one process, use
`npm run build && npm run server` and open http://localhost:8787. Set `PORT`
to change the port, or `VITE_SERVER_URL` at build time to point the site at a
server somewhere else. `npm run build:solo` builds a café with no server at
all.

## 🔑 accounts

Guests need nothing: your look, name and aura are kept in the browser. If you
sign in with discord, the server keeps them, so they follow you to any
browser. Aura is then counted by the server.

The laptop's notes, tasks, journal and calendar work the same way: a guest's
stay in the browser; signed in, they're kept with the account on the server
and only ever sent back to that account. The first sign-in in a browser moves
the guest's things across, and signing out wipes the account's copy from that
browser. Settings › account exports everything as json or deletes it, here and
on the server.

> [!NOTE]
> [docs/REGULARS.md](docs/REGULARS.md) covers how this works, how local
> progress carries over (capped), and the plan for the rest of the regulars
> update.

<details>
<summary><b>⚙️ server settings</b></summary>
<br>

| variable | what it's for |
|---|---|
| `PORT` | port to listen on (default 8787) |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | a hosted Turso database (`libsql://…`). This keeps accounts on free hosting. When set, `DB_PATH` is ignored |
| `DB_PATH` | otherwise, a local sqlite file (default `data/sukepuyagi.db`). It only lasts if it's on a persistent disk. Render's free plan has none |
| `SITE_URL` | the site's origin, or several separated by commas. Sockets from other pages are refused, and sign-in only returns here. Unset, any page may connect, and the server warns about it |
| `PUBLIC_URL` | this server as the internet reaches it, e.g. `https://sukepuyagi.onrender.com`. Used for discord's redirect |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | from the discord developer portal. Without them, sign-in is hidden |
| `TRUST_PROXY_HOPS` | how many proxies add to `x-forwarded-for` (render: 1). Unset, the first entry is used as before, and a client can spoof it |
| `YOUTUBE_API_KEY` | for youtube search in the music app |
| `LINGER_MS` | how long someone whose connection drops stays in the room before others see them leave (default 8000) |
| `RESUME_MS` | how long a seat and a game side wait for someone whose connection dropped mid-game (default 60000) |
| `VITE_STUN` | at build time: the STUN server voice chat uses to find a way between two browsers (default Google's public one). It sees the address of whoever uses voice |

</details>

<details>
<summary><b>🗄️ keeping accounts for free with turso</b> (manual)</summary>
<br>

1. Make a free account at https://turso.tech and install their CLI.
2. Run `turso db create sukepuyagi`. Then `turso db show sukepuyagi --url`
   gives the `libsql://…` address, and `turso db tokens create sukepuyagi`
   gives a token.
3. Set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` on the server, in the host's
   dashboard and never in the repo. The tables are created on first start.

</details>

<details>
<summary><b>🎮 setting up discord sign-in</b> (manual)</summary>
<br>

1. Create an application at https://discord.com/developers/applications.
2. Under OAuth2, add the redirect `<PUBLIC_URL>/auth/discord/callback`. For
   local development that's `http://localhost:5173/auth/discord/callback`,
   with `PUBLIC_URL=http://localhost:5173`, because vite passes `/auth`
   through.
3. Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `PUBLIC_URL` and
   `SITE_URL` on the server. Keep the secret in the host's dashboard, never in
   the repo.

The café only asks discord for `identify` and keeps only the discord user id.

</details>

## 🧪 ci

Every pull request, and every push to `main`, runs
[`.github/workflows/ci.yml`](.github/workflows/ci.yml) on GitHub Actions:
`npm ci`, `npm test` and `npm run build` (typecheck and production build) on
Node.js 22, with npm's download cache kept between runs. It only reads the
code: no secrets, no write access. The tests need no real credentials. Their
servers use a fresh database file each, local stand-ins for YouTube and
Discord, and never pick up `DATABASE_URL`, Discord or YouTube keys from the
environment they run in.

## 🗺️ layout

<details>
<summary>where everything lives</summary>

```
src/
  main.ts            hud wiring: status line, sound mixer, music, drinks menu, the rest
  account.ts         signing in: the token, the discord round trip, the account tab
  net.ts             the line to the server: hello, seats, looks, chat, aura, reconnecting
  chat.ts            the chat panel and speech bubbles
  nametags.ts        names (and titles) over heads
  names.ts           your name: random to start, cleaned the same way as the server
  regular.ts         titles for coming back, counted locally for guests
  editor.ts          the look panel: your look, special pieces, account
  corner.ts          pegboard notes, table notebooks, the record shelf (panels)
  cafe/
    cafe.ts          scene assembly, input, seat picking, walking, main loop
    room.ts          the café, garden and street: furniture, seats, lights
    character.ts     the character: hair, faces, outfits, accessories, specials
    patron.ts        one person: walking, climbing on, seated idle
    wardrobe.ts      colour palettes, shuffle, saving your look
    aura.ts          aura: local for guests, the server's for accounts
    drinks.ts        the menu and drink models
    cat.ts           yuumi, the café cat
    sky.ts           the night sky (always night)
    boards.ts        painting the pegboard, notebook pages and record shelf
    painting.ts      the brush and palette someone at the mural carries
    nav.ts           walkability grid + a*
    batch.ts         merges static meshes to cut draw calls
    camera.ts        orbit camera kept inside the café's spaces
    look.ts          low-res render + grain/dither/grade
    rain.ts, audio.ts
  laptop/            the laptop: pomodoro timer, its look (kit), the desktop
    os/              windows, taskbar, icons, themes, sounds, settings, reminders,
                     and the vault: private app data, synced for accounts
    apps/            notes, tasks, journal, calendar, regulars, mixtapes… (each loaded on first open)
  music/             the café's generated tapes and the youtube screen
  mural/             the shared mural wall: painting screen and brushes
  tavli/             the tavli board in the games app
server/
  server.mjs         the room: presence, seats, chat, music, tavli, notes, mural, aura
  store.mjs          the database (libsql: a local file or turso): accounts, sessions, wallets…
  auth.mjs           discord sign-in and one-time login codes
  economy.mjs        aura rules: titles, the carry-over cap
  clean.mjs          checking what clients send
  vault.mjs          the checks and limits on the laptop's private things
shared/
  tables.json        which table each seat is at (for table chat and notebooks)
  aura.json          prices, the title ladder and carry-over caps
  tavli.ts           tavli rules, checked by the server
  tracks.json        the café tapes' ids and lengths
test/                node:test suites; server.test.mjs runs real servers and clients
docs/
  SPEC.md            what the café is and should be
  ROADMAP.md         what's built and what's next
  REGULARS.md        the regulars update: design, risks, acceptance criteria
```

</details>

`character.ts` and `look.ts` started as copies of the portfolio's `/drive`
game files. They were copied rather than imported, so the driving game is
never affected.

<div align="center">
<br>
<sub>🌙 open all night · <a href="https://cafe.yukselkoc.com/">cafe.yukselkoc.com</a></sub>
</div>
