# roadmap

## phase 1 — the room (current)
- [x] separate vite + typescript + three.js project. `/drive` is not touched.
- [x] night café interior: counter and back bar, tables, wall table, window bar, lanterns, noren, plants
- [x] street outside: wet road, far buildings with lit windows, street lamps, a vending machine
- [x] `/drive` character, parameterised by appearance (skin, hair, coat, bag)
- [x] 31 selectable seats with hover marker; taken seats can't be picked
- [x] a* walking around furniture, climbing on, standing up to change seats
- [x] seated idle: typing bursts, resting, glancing round, sipping
- [x] camera: drag to orbit, scroll to zoom, kept inside the room, seat and room views
- [x] rain particles; synthesised rain and café ambience with separate toggles and volumes, saved locally
- [x] lowercase hud matching `/drive`
- [x] low-power loop: fps caps, sub-stepped catch-up
- [ ] tune lighting and seat poses on more screens; touch pinch-zoom
- [ ] small rain splashes and drips on the glass; a passing car now and then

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
