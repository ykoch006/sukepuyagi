# sukepuyagi: notes for Claude

A cosy multiplayer night café built with three.js and Vite, with a Node WebSocket server. The full file map is in `README.md` under "layout". The product intent is in `docs/SPEC.md`, and `docs/ROADMAP.md` records what's built and what's next. Read those sections only when a task needs them.

## Commands

| what | command | notes |
|---|---|---|
| dev client | preview `cafe` (`.claude/launch.json`) | Vite on :5174, strict port. It proxies `/ws` and `/auth` to :8787 |
| café server | preview `server` | :8787. The client works without it: solo, and it keeps retrying |
| typecheck | `npm run typecheck` | `tsc --noEmit`, strict, no unused locals or params. **This is the lint step.** There is no eslint or prettier |
| tests | `npm test` | node:test runs `test/*.test.mjs`. Some suites start real servers |
| one suite | `node --test test/<name>.test.mjs` | Node ≥22.18 imports `.ts` directly |
| build | `npm run build` | typecheck plus the Vite build. CI runs `npm ci && npm test && npm run build` |

Checks scale with the change. A client-only edit needs `npm run typecheck`, plus the suite that covers the file if one exists. Run the full `npm test` when you touch `server/`, `shared/` or a tested module, and before you commit. Use `npm run build` only before a PR. Pipe long output through `tail -30` or `grep -E "fail|error"`.

## Entry points

- `src/main.ts` wires the HUD. It creates the café, net, chat, laptop, music and camcorder. Dev builds expose `window.cafe`, `net`, `aura`, `settings`, `laptop` and others.
- `src/cafe/cafe.ts` holds `createCafe()`: the scene, renderer, input, seat picking, walking and the main loop. In dev, `cafe.debug` returns `{ you, room, nav, rig, renderer, peers, sky(date) }`.
- `src/cafe/room.ts` holds `buildRoom()`: every piece of furniture, the seats and the lights. At 2.2k lines it's the largest file. Grep it for a named piece rather than reading the whole file.
- `src/cafe/look.ts` renders at low resolution (360 px tall) and applies grain, dither and grade. `batch.ts` merges static meshes per material.
- `src/cafe/character.ts` and `patron.ts` cover people. `camera.ts` is the orbit rig, kept inside `spaces`. `nav.ts` is the walk grid plus A*.
- `src/camcorder/` is first-person mode. `src/laptop/` is the in-café OS: `os/` for the shell, `apps/` for the lazily loaded apps.
- `server/server.mjs` handles room state and messages. `store.mjs` is the database (libsql). `clean.mjs` validates everything the client sends.
- `shared/` holds data and rules used by both sides. `shared/tables.json` must match `room.ts`'s seat order, and the dev console warns when it doesn't.

## Rules

- **Preserve behaviour.** Don't change features, networking or saved-data formats unless the task asks for it. Any field the client sends passes through `server/clean.mjs`, with a test.
- **Visual consistency.** Keep the low-res render, the grain and dither pipeline, and the existing palettes. Build new scenery procedurally from three.js primitives and canvas textures, as `room.ts` does. Don't add model or texture downloads, because the core scene must work offline.
- **Rendering performance.** Merge new static meshes via `batch.ts`. Don't add per-frame allocations or extra shadow-casting lights. The shadow map redraws only on movement, so keep it that way. Hold 60 fps focused and 8 fps in the background. Check draw calls before and after any scene change (see the `visual-check` skill).
- **Scope.** Make the smallest change that does the job. Don't do unrelated refactors or add new dependencies.
- **Style.** Comments are short, lowercase and plain-spoken, like the existing code. Copy that tone in docs and commit messages.

## Working efficiently

- Grep or read a line range before opening big files: `room.ts`, `cafe.ts`, `main.ts`, `server.mjs`, `character.ts`.
- Use `/cafe-3d` before you change 3D scenery or characters, and `/visual-check` to verify a visible change in the browser preview.
- Check by reading text first (`read_page`, console, `javascript_tool`) and take one screenshot as proof at the end. Stop after three visual refinement passes and report what's left.
