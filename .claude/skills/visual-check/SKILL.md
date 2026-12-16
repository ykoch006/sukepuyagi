---
name: visual-check
description: Use to verify a visible change to the café, laptop or camcorder in the Claude Desktop browser preview, cheaply. Gives console, draw-call and frame-time checks, with a single proof screenshot.
---

# visual check in the browser preview

1. `preview_start {name: "cafe"}` (Vite on :5174, with HMR, so no reload is needed after edits). Start `server` as well only when the change involves other people, chat, aura or saving.
2. Errors: `read_console_messages {onlyErrors: true}`. Also look for the `tables.json is out of date` warning when you've touched seats. Without the `server` preview, `WebSocket … /ws failed` errors are expected, so ignore them.
3. Numbers, via `javascript_tool` (dev builds expose `window.cafe`). The post-process pass resets the counters, so sum a whole frame:
   ```js
   const r = cafe.debug.renderer; r.info.autoReset = false; r.info.reset();
   await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f)));
   const out = { calls: r.info.render.calls, tris: r.info.render.triangles, geos: r.info.memory.geometries, tex: r.info.memory.textures };
   r.info.autoReset = true; out
   ```
   Baseline (2026-12-16, room view, no server): about 255 calls, 43k tris, 37 textures. Take this before and after a scene change. A static decor change should add few or no calls, because it merges. Explain any jump.
4. Frame time, if the change could be heavy: count `requestAnimationFrame` ticks over 2 s. It should stay near the display rate while the pane is visible (a hidden pane throttles, so check with `tabs_context`).
5. Useful states: `cafe.debug.sky(new Date(...))` for day or night, `cafe.debug.rig` for the camera, and `?table=<seat label from shared/tables.json>` in the URL, which seats you at that table once you're in.
6. Proof: one `computer {action: "screenshot", scale: 0.5}` at the end, and a `zoom` on the region you changed if needed. Don't screenshot every step. Prefer `read_page` and JS for checking text and state.

Limit visual refinement to three passes, then report what's still off.
