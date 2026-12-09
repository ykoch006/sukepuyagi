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
- [x] aura stand-in: 1 a minute while seated, kept in the browser until phase 4 moves it to the server
- [x] shuffle for a random wearable look
- [x] your look is kept in the browser between visits
- [ ] later: more styles and pieces as the cosmetics shop arrives (phase 4)

## phase 3 — other people
- [x] realtime server: node + ws, one public room (cap 40), serves the built site too
- [x] presence: real people walk in the door, to their seat and out again; looks update live
- [x] seats held by the server: you only walk once it says yes; a double grab gets "someone just took that seat"
- [x] only seat choices and looks go over the wire; every browser routes the walks itself on the same grid
- [x] reconnects with backoff and keeps your seat; works alone when the server is down
- [x] guards: looks checked field by field, 2 kb messages, rate limit, 4 connections per address
- public instances (more than one room, overflow into the next)
- extra chairs at a table, ghost overflow
- [x] chat: speech bubbles over heads, a collapsible panel of recent lines (enter opens it), last 20 room lines for newcomers
- [x] table chat: only reaches people at your table; the server groups seats by `shared/tables.json`
- [x] names: a random quiet two-word name, changeable in the look panel; arrivals and leavings in the log
- [x] chat guards: 200 characters, control and invisible characters stripped, 4 lines at once then one every 2 s
- availability status; block, mute and report
- ghost mode

## phase 4 — accounts and aura
- discord sign-in, persistent profiles
- server-authoritative aura from heartbeat sessions, one earning session per account (replaces the local stand-in; prices and owned specials move server-side)
- cosmetics shop and inventory
- private, invite-only instances; discord invites and rich presence

## phase 5 — sound and voice
- distant traffic, white and brown noise channels
- user-supplied music (local file or stream url)
- opt-in voice chat (webrtc), per-table
