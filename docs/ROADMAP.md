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

## neighbourhood update
Places beyond the café, all on the same account, character, inventory, aura
and friends. Always night, the same low-resolution dithered look, and only
the place you're in is loaded. Travel is a button, not a walk across a map:
this stays a café with a few rooms off it, not an open world.

Shared groundwork: a place is a module with `enter(canvas)` and `leave()`
(`src/places/`). The café is the hub and pauses while you're away. Furniture
is one catalogue (`shared/furniture.json`), checked by the server, drawn
from boxes by the client, and placed on a grid.

### stage 1: your apartment
- [x] a small private room, reached from the café and back
- [x] furniture on a grid: pick from what you have, place, rotate, pick up, store
- [x] the basics free; more pieces bought with aura through the existing shop
- [x] the layout kept with your account (on this browser for guests), checked on the server: real pieces, only ones you own, inside the room, no overlaps
- [x] you in your room: walk about (click or wasd, round the furniture) and sit on chairs, the sofa, the armchair or the bed
- [x] wall, floor and lighting choices (five walls, five floors, four lights)
- [x] your laptop at your own desk (the same laptop as the café: its apps, things and settings)
- [x] a record display (the songs on your mixtapes) and a tape shelf (your mixtapes, to put on); lamps switch on and off
- [x] invite friends over, or they ring the bell and you let them in; the door is closed by default, friends ring, or invited only, decided on the server. blocks and closing the door end visits
- [x] in a room together: you see each other walk and sit, and talk reaches only the room
- [x] the café's graphics settings reach the room; a reload or dropped connection puts you back in the room you were in
- [x] seeing who's home in the friends list (only to friends, never in ghost mode or with the door closed)

### stage 2: the station and the record shop
- [ ] a night-time train platform joining the café, the apartments and the record shop; boarding is a short ride, not a walk
- [ ] the record shop: crates to flip through, listening corner
- [ ] playback only through services that allow it: the café's own tapes, youtube references, and spotify through its official web playback sdk for people with spotify premium who sign in to spotify themselves (no downloading or extracting, keys on the server only). check spotify's developer terms first: shared or synced listening may not be allowed, in which case spotify stays a personal player at home
- [ ] put records on a mixtape; mixtapes on sale shelves for friends
- [ ] collectible decorative records (bought with aura, purely decorative), shown on the apartment record display
- [ ] the station and shop shared with others in the café's room, like the café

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

## camcorder update
- [x] first person (v, or the "first person" button): the camera behind your eyes, drag to look, wasd along where you look; your figure hides for you and turns for everyone else. in your room the two open walls close while you're in first person
- [x] a handheld camcorder after the sony trv900e (c): silver-grey 3ccd body, square lens hood, top handle with the mic over the lens, rear eyepiece, flip-out lcd and grip strap. picking it up puts you in first person; everyone else sees it in your hands (it travels with your look, never saved with it)
- [x] minidv viewfinder over the middle 4:3 of the view: stby / ● rec, h:mm:ss:ff timecode, zoom bar (up to 12×, scroll or + −), battery, tape mode, corner marks
- [x] photos (p) and recordings (r) from the 3d canvas only, so names, chat, the laptop, voice and youtube players never get in. no audio at all. 640×480 jpeg stills; webm (mp4 on safari) video at 25 fps, capped at 60 s, the stream and recorder let go of when it ends
- [x] vintage effects, each one switchable, with one strength: tape colour, colour bleed, scanlines, noise, vignette, tracking wobble, a burned-in date and time
- [x] album app on the laptop: thumbnails, playback, rename, download, delete. kept in this browser (indexeddb), never uploaded; nobody else sees it
- [x] works in the café and in rooms (yours or a friend's); any new place only has to offer the same small lens (frame tap, zoom) and first-person switch
- [ ] later: sound on tapes (café ambience only, never voice), filming a friend's room checked with two signed-in accounts, the album shown in the file manager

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
