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

## phase 2 — your character
- appearance editor: hair styles as separate lock sets, hair/skin/face presets, coat and clothing modules
- accessory slots (glasses, hats, headphones, scarves)
- local persistence of the appearance

## phase 3 — other people
- realtime server (websocket rooms), public instances
- presence: seats taken by real people, walking replicated
- extra chairs at a table, ghost overflow
- speech bubbles, collapsible history, table chat
- availability status; block, mute and report
- ghost mode

## phase 4 — accounts and aura
- discord sign-in, persistent profiles
- server-authoritative aura from heartbeat sessions, one earning session per account
- cosmetics shop and inventory
- private, invite-only instances; discord invites and rich presence

## phase 5 — sound and voice
- distant traffic, white and brown noise channels
- user-supplied music (local file or stream url)
- opt-in voice chat (webrtc), per-table
