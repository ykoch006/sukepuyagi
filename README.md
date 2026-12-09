# sukepuyagi

A virtual Japanese café where it's always night. You sit down, get your own work done, and other people are around.

```
npm install
npm run server   # the café server on :8787 (one public room)
npm run dev      # http://localhost:5173, passes /ws through to the server
npm run build
```

Without the server the café still works, just with nobody else in it; it keeps
retrying in the background. To run the whole thing as one process,
`npm run build && npm run server` and open http://localhost:8787 (set `PORT`
to change it, or `VITE_SERVER_URL` at build time to point the site at a server
somewhere else).

Click a free seat to sit. Press enter to chat. Drag to look around and scroll to zoom. The sound controls are top right.

## Layout

```
src/
  main.ts            hud wiring: status line, view toggle, sound mixer
  style.css          the lowercase hud
  editor.ts          the look panel
  net.ts             the line to the server: hello, seats, looks, chat, reconnecting
  chat.ts            the chat panel and speech bubbles
  names.ts           your name: random to start, cleaned the same way as the server
  cafe/
    cafe.ts          scene assembly, input, seat picking, main loop
    room.ts          the café and street: furniture, seats, lights, noren
    character.ts     the /drive character: hair styles, faces, outfits, accessories
    wardrobe.ts      colour palettes, shuffle, saving your look
    aura.ts          aura balance, special prices, what you own (local for now)
    patron.ts        one person: walking, climbing on, seated idle
    nav.ts           walkability grid + a*
    batch.ts         merges static meshes to cut draw calls
    camera.ts        orbit camera kept inside the room
    look.ts          low-res render + grain/dither/grade (from /drive)
    rain.ts          rain streaks
    audio.ts         synthesised rain and café ambience
server/
  server.mjs         one public room: who's here, seats, chat; serves dist/
shared/
  tables.json        which table each seat is at (the server uses it for table chat)
docs/
  SPEC.md            the full feature spec
  ROADMAP.md         phases and progress
```

`character.ts` and `look.ts` started as copies of `my-portfolio/app/drive/_game/girl.ts` and `look.ts`. They're copied rather than imported, so the driving game is never affected.
