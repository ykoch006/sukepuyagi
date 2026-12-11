# roadmap

## phase 1 — the room (done)
- [x] separate vite + typescript + three.js project. `/drive` is not touched.
- [x] dusk café interior: small counter and back bar, tables, rugs, murals, plants, noren
- [x] separate areas: raised tatami room behind shoji, reading alcove, quiet bay behind slats, window bar
- [x] the room isn't a box: alcove set into the back wall, bay out of the right wall, glass back wall with a garden door
- [x] back garden under a canvas sail: maple, stone lantern, string lights, bistro table, wall bench
- [x] covered smoking corner with an ashtray and smoke
- [x] varied lighting: paper globes, cone pendants, sconces, andon, floor lamp, stone lantern, string lights
- [x] narrow side street: packed 2–4 storey buildings, an izakaya with lanterns, shops, signs, AC units, poles and wires, vending machines, bikes
- [x] `/drive` character with a slim body, parameterised by appearance (skin, hair, coat, bag)
- [x] selectable seats with hover marker; taken seats can't be picked
- [x] a* walking around furniture, climbing on, standing up to change seats
- [x] seated idle: typing bursts, resting, glancing round, sipping
- [x] camera: drag to orbit, scroll or pinch to zoom, kept inside the café's spaces, seat and room views
- [x] rain with splashes; drops beading and running down the window glass
- [x] a car creeping down the lane now and then, with tyre hiss and engine panning past
- [x] synthesised rain and café ambience with separate toggles and volumes, saved locally
- [x] lowercase hud matching `/drive`; tap and pinch wording on touch screens
- [x] smooth at display refresh when focused (merged static meshes, lazy shadows); 8 fps in the background
- [x] checked on phone portrait and desktop; seat poses checked on every seat type

## phase 2 — your character (done)
- [x] in-café look panel ("you"): the camera turns to face you and a box follows you while you change
- [x] hair styles as separate lock sets: wolf, bob, long, bun, buzz; ten hair colours
- [x] faces: calm, smile, sleepy, bright; six skin tones
- [x] clothing modules: coat, hoodie, sweater, haori, in a main colour with an accent colour for trims
- [x] accessories: round or square glasses; beanie, cap or bucket hat; headphones, scarf, bag
- [x] special tab: pieces bought with aura — blindfold, hunting hat (tricorne), ushanka, high collar (full uniform), suit and tie, cat ears. each takes one or more slots and replaces the everyday pieces there; suit and uniform are painted onto the body so nothing clips
- [x] aura: 1 a minute while seated. guests keep it in the browser; signed-in accounts on the server (regulars update, phase A)
- [x] shuffle for a random wearable look
- [x] your look is kept in the browser between visits
- [ ] later: more styles and pieces

## phase 3 — other people
- [x] realtime server: node + ws, one public room (cap 40), serves the built site too
- [x] presence: real people walk in the door, to their seat and out again; looks update live
- [x] seats held by the server: you only walk once it says yes; a double grab gets "someone just took that seat"
- [x] only seat choices and looks go over the wire; every browser routes the walks itself on the same grid
- [x] reconnects with backoff and keeps your seat; works alone when the server is down
- [x] guards: looks checked field by field, 2 kb messages, rate limit, 4 connections per address
- [x] walk freely with wasd; positions are shared (rate limited) so others see you walk
- [ ] public instances (more than one room, overflow into the next)
- [ ] extra chairs at a table, translucent overflow sitters (regulars update, phase D)
- [x] chat: speech bubbles over heads, a collapsible panel of recent lines (enter opens it), last 20 room lines for newcomers
- [x] table chat: only reaches people at your table; the server groups seats by `shared/tables.json`
- [x] names: a random quiet two-word name, changeable in the look panel; arrivals and leavings in the log
- [x] chat guards: 200 characters, control and invisible characters stripped, 4 lines at once then one every 2 s
- [ ] availability status; block, mute and report (regulars update, phase B)
- [ ] ghost mode (regulars update, phase B)

## laptop update (plan and acceptance criteria in docs/LAPTOP_UPDATE.md)
- [x] phase A: desktop foundation. windows, taskbar, icons, themes, fullscreen, shortcuts, remembered layout, settings with frame-rate caps and low power
- [x] phase B, first part: notes, tasks, journal, calendar with reminders, calculator; private data kept with your account; export and delete everything
- [x] phase B, the rest: focus goals, statistics, the files view, desktop folders (table focus sessions still to do)
- [x] phase C: regulars (friends, statuses, ghost mode, familiar faces, join a friend), mail, postcards, guestbook, noticeboard, reports (sessions and language exchange still to do)
- [ ] phase D: creative. mixtapes done; photo mode and album, paint, webring, receipts deferred
- [x] phase E: games (solitaire, minesweeper, chess and reversi against the computer or at your table, pet, terminal); table games don't survive a reconnect yet
- [x] phase F: customisation (chassis, keys, bezel, stickers, icon styles, cursors, wallpapers, screensavers, boot screen, aura shop pieces); others at your table don't see your chassis yet
- [ ] phase G: done: voice at your table, white and brown noise, picture-in-picture, table invitation links, games survive a dropped connection. still to do: public and private instances, discord presence, music playlists and radio, mobile testing

## phase 4 — café life (done; built after phase 3 and never listed here)
- [x] the laptop: flips up when you click it. music, pomodoro timer, look (wallpaper, lid, sticker, highlight) and games apps
- [x] music: a shared queue of the café's own generated tapes and youtube videos (searched by the server, played in sync), a "just me" private queue, skip votes, two songs each
- [x] records played lately, on a shelf you can replay from
- [x] tavli at your table: play whoever's sat with you, or the house; the server checks every move
- [x] order drinks at the counter, the coffee machine or the vending machine; you hold it and others see it
- [x] the café front, an outdoor street, snow and dusk, a sky that follows uk time, world clocks
- [x] titles for coming back (new face to part of the furniture), shown under names
- [x] a pegboard of sticky notes, a notebook on every table to draw in together, pin drawings to the board
- [x] yuumi the café cat: wanders on the same clock for everyone, click to pet
- [x] the mural wall in the tatami room: shared painting with brushes, shapes, eyedropper, zoom, undo of your own, a stabiliser, private references; a private mural kept in your browser; you're seen painting

## the regulars update (in progress)
The full plan, risks and acceptance criteria are in [REGULARS.md](REGULARS.md).

### phase A: identity and persistence (built; needs discord keys and a turso database to go live)
- [x] sqlite database through libsql, either a local file or a free hosted turso database: accounts, sessions, profiles, prefs, wallets, owned items, a purchase ledger
- [x] discord sign-in (identify scope only), state bound to the browser, one-time login codes, hashed 60-day session tokens
- [x] guests carry on as before; a new account takes the browser's look and name
- [x] one carry-over of local aura, specials and visits per account, capped at 300 aura, 5 days and 300 minutes
- [x] server-authoritative aura: 1 a minute while seated and the connection is alive, background tabs count, one connection (and one earner) per account
- [x] purchases checked on the server; specials only shown if owned; titles worked out on the server; guests' specials and titles stay on their own screen
- [x] sign out, sign out everywhere, delete account
- [x] websocket origin check (`SITE_URL`), forwarded-for hops (`TRUST_PROXY_HOPS`)
- [x] tests: 41 across the economy, store (including parallel purchases and claims), sign-in and real multi-client servers
- [ ] needs doing by hand: register the discord app, make a turso database, set the keys

### phase B: privacy and moderation
- [ ] availability (open to conversation, focusing, away) and activity
- [ ] ghost mode, enforced by the server
- [ ] block, mute, report; per-account limits; admin tools; retention
- [ ] drop youtube's iframe_api script for postMessage; a content security policy

### phase C: regulars
- [ ] friends, familiar faces, profiles, the "regulars" laptop app

### phase D: natural interactions
- [ ] wave, nod, smile, raise cup; table invitations; extra chairs and overflow

### phase E: validation
- [ ] multi-client, privacy-leak, persistence, mobile and long-run checks for everything above; a low-power mode

## later
- private, invite-only instances; discord invites and rich presence
- distant traffic, white and brown noise channels
- opt-in voice chat (webrtc), per-table
