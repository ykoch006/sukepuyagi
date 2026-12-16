---
name: visual-check
description: Use to verify a visible change to the café, laptop or camcorder in the Claude Desktop browser preview, cheaply. Gives console, draw-call and frame-time checks, with a single proof screenshot.
---

# visual check in the browser preview

1. Start the `server` preview, then `cafe` (Vite on :5174, with HMR). Without the server the café stays behind its "opening the café…" shutter. Close the extra tab the server opens. Show the pane (`show_pane preview`) before measuring.
2. Errors: `read_console_messages {onlyErrors: true}`. Also look for the `tables.json is out of date` warning when you've touched seats. Messages marked "from an earlier page load" are old.
3. Set up helpers once per page load, via `javascript_tool` (dev builds expose `window.cafe`). Wait about 6 s after a reload first:
   ```js
   cafe.debug.sky(new Date("2026-12-16T23:00Z"));
   const F = cafe.debug.rig.view.focus.constructor;
   window.v = async (yaw, pitch, dist, x, y, z) => { cafe.debug.rig.frame({ yaw, pitch, dist, focus: new F(x, y, z) }); await new Promise(r => setTimeout(r, 2000)); };
   // main-pass draw calls per frame at a viewpoint. shadow passes are left out: they run only while something moves.
   window.at = async (...a) => { await v(...a); const r = cafe.debug.renderer, orig = r.renderBufferDirect.bind(r); let n = 0; const f0 = r.info.render.frame;
     r.renderBufferDirect = function (c, s, g, m, o, gr) { if (!m.isMeshDepthMaterial && !m.isMeshDistanceMaterial) n++; return orig(c, s, g, m, o, gr); };
     await new Promise(f => setTimeout(f, 2000)); r.renderBufferDirect = orig; return +(n / ((r.info.render.frame - f0) / 2)).toFixed(1); };
   ```
   Don't count with `requestAnimationFrame`: it often doesn't tick while a tool runs.
4. Fixed viewpoints for screenshots and counts (`v(...)` / `at(...)`):
   - default `0.94, 0.5, 8.5, 0, 0.9, 0`
   - front `Math.PI, 0.35, 6, 0, 1.2, -1`
   - counter `0, 0.15, 6, 0, 1.6, 1`
   - left `Math.PI/2, 0.2, 5, -3, 1.6, 0.3`
   - right `-Math.PI/2, 0.2, 5, 3.5, 1.6, 0`
   - ceiling `0.3, -0.35, 4, 0, 2.6, 1.5`
   - street `0, 0.12, 9, 0, 2.6, 7`

   Main-pass calls per frame: before the overhaul, front 221, counter 154, default 132. After phase 1: 222, 161 and 161. The default view rose because the camera can now go higher, not because the scene got heavier. Compare the same viewpoints before and after, and explain any jump. To get a "before" number, `git stash`, reload, measure, then `git stash pop`.
5. Useful states: `cafe.debug.rig` for the camera, and `?table=<seat label from shared/tables.json>` in the URL, which seats you at that table once you're in.
6. Proof: one `computer {action: "screenshot", scale: 0.5}` at the end, and a `zoom` on the region you changed if needed. Don't screenshot every step. Prefer `read_page` and JS for checking text and state.

Limit visual refinement to three passes, then report what's still off.
