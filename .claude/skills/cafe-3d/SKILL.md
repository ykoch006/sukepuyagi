---
name: cafe-3d
description: Use before adding or changing 3D scenery, furniture, lighting, characters or camera in the café (src/cafe/, src/places/, src/camcorder/). Covers how the scene is built, the visual rules and the performance budget.
---

# café 3D development

## how the scene is put together
- `room.ts` `buildRoom()` builds the whole café, garden and street into one `group`. It returns `seats`, `obstacles` (nav rects), `machines` and painted `surface`s. Near the end, `mergeChildren(group)` (from `batch.ts`) merges every plain mesh **directly under `group`** into one mesh per material and shadow setting.
  - Static decor: add the meshes as direct children of `group`, reuse an existing material, and they merge for free.
  - Anything that moves, gets picked or gets repainted goes in its own `Group` (e.g. the notebooks). Groups are not merged.
  - A solid object needs an `obstacles` rect so `nav.ts` walks around it. A new seat also has to be added to `shared/tables.json` in seat order (the dev console warns on a mismatch).
- `cafe.ts` `createCafe()` owns the renderer, the loop and input. Shadows are manual (`shadowMap.autoUpdate = false`, with `needsUpdate = true` only on movement).
- `look.ts` renders at `RENDER_HEIGHT` 360 and adds grain, dither and grade. Fine detail below a few low-res pixels won't show, so don't model it.
- `character.ts` builds people from primitives. Hair is merged too. `patron.ts` animates them.
- `sky.ts` follows UK time. Test night and day with `cafe.debug.sky(new Date("2026-12-16T23:00Z"))`.

- **Floors.** `floorAt(x, z, level)` gives the height under someone (steps, the sunken corner, the stairs, the platforms). There are two walking levels: 0 is the main floor plus the mezzanine, 1 is the gallery over the little rooms. They overlap in plan, so the gallery has its own grid (`room.deck`) and is joined through one doorway (`GATES`, `levelAt`, `inGate`). `Patron.level` follows `levelAt`, `Seat.level` says where a seat is, and `cafe.ts` `route()` joins paths across the doorway. Positions on the wire carry `l`.

## rules
- Build procedurally from primitives and `CanvasTexture`s. No downloaded models or textures, and no new dependencies.
- Reuse the existing palette and materials from nearby code. Prefer one shared material over many near-identical ones (merging buckets by material).
- No new shadow-casting lights. Set `castShadow` only on things big enough to read at 360 px.
- No allocations in per-frame code (`new THREE.Vector3` and the like inside the loop). Hoist scratch objects.
- Dispose geometries, materials and textures of anything removed at run time.
- Read `room.ts` in slices: grep for the nearest named piece and its line, then read about ±60 lines.

## done means
`npm run typecheck` passes, draw calls are measured before and after, and you've looked at it once. Use `/visual-check` for those last two.
