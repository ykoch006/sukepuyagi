# sukepuyagi

A virtual Japanese café where it's always night. You sit down, get your own work done, and other people are around.

```
npm install
npm run dev      # http://localhost:5173
npm run build
```

Click a free seat to sit. Drag to look around and scroll to zoom. The sound controls are top right.

## Layout

```
src/
  main.ts            hud wiring: status line, view toggle, sound mixer
  style.css          the lowercase hud
  cafe/
    cafe.ts          scene assembly, input, seat picking, main loop
    room.ts          the café and street: furniture, seats, lights, noren
    character.ts     cat-headed patron on the /drive body, by appearance
    patron.ts        one person: walking, climbing on, seated idle
    nav.ts           walkability grid + a*
    camera.ts        orbit camera kept inside the room
    look.ts          low-res render + grain/dither/grade (from /drive)
    rain.ts          rain streaks
    audio.ts         synthesised rain and café ambience
docs/
  SPEC.md            the full feature spec
  ROADMAP.md         phases and progress
```

`look.ts` and the body in `character.ts` started as copies of `my-portfolio/app/drive/_game/look.ts` and `girl.ts`. They're copied rather than imported, so the driving game is never affected.
