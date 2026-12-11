# sukepuyagi — specification

A permanently night-time virtual Japanese café. People come here to work on their own things and can talk to others casually. Working comes first and gaming second. The page has to be comfortable left open in a background tab for hours.

## Visual direction

- Built on the `/drive` look from the portfolio site (`my-portfolio/app/drive`). Low-res render target scaled up with nearest filtering, film grain, 4×4 ordered dither to about 5 bits per channel, colour grade and vignette.
- Retro, low-poly, flat-shaded Lambert materials. All geometry and textures are procedural (canvas pixel textures).
- A quiet, contemporary Japanese café: cream plaster, grey tile, pale oak, paper globe lamps, canvas noren, a slatted counter. It's split into areas: the main floor, a raised tatami room behind shoji, a quiet bay behind slatted screens, a reading alcove set into the back wall, a window bar, and a back garden through a glass door with a covered smoking corner. Lighting varies by area: paper globes, cone pendants over the counter, sconces, andon floor lanterns, a fabric floor lamp, a stone lantern and string lights in the garden. Rugs and original murals break up the walls and floor.
- Always dusk outside. The café sits on a narrow side street packed with small 2–4 storey buildings: an izakaya with red lanterns across the lane, little shops and shutters, lit windows, AC units, vertical signs, utility poles and a tangle of wires, vending machines, bikes and potted plants. Rain on the lane, a violet-to-amber sky in the gaps between roofs. Building backs close in around the garden.
- Minimal lowercase interface: plain words over the canvas, a surface only where controls need one. No SaaS dashboard look, rounded cards, gradients or decorative chrome.

## Features

### Characters
- The `/drive` character (painted pixel face, layered locks, gumdrop coat, stubby arms) is the base for everyone.
- Customisable hairstyle, hair colour, skin tone, face and clothing.
- Modular clothing and accessories.
- Outfits inspired by popular anime and TV, made only from original or properly licensed assets.
- Walking, climbing onto a seat, sitting and working animations.

### Seating
- Pick a seat and your character walks to it, routing around furniture, or walk about with WASD.
- Tables can say you're welcome to join, and you can ask politely to join an occupied one. The people there accept or decline. Invitations can be turned off.
- You can ask for an extra chair where the room has space.
- When no physical chairs are left, overflow users sit as translucent figures. These are not ghost mode.

### Ghost mode
- A private focus mode: you don't see other people and they don't see you.
- The server enforces it. A ghost never appears in anything another client receives: presence, counts, positions, seats, bubbles, chat or friend presence. Your public seat is given up, you can sit anywhere in your own view, and your seat is checked again when you come back.
- Ambient sound, your own music, the laptop, the look panel and Aura earning keep working. Multiplayer chat and social notifications pause.

### Communication
- Real-time text shown mostly as speech bubbles above characters.
- An optional collapsible history, so messages aren't missed while you're working in another app.
- Conversations per table, plus optional private messages.
- Opt-in voice chat at your table (built): peer to peer, only between people at the same table who both turned it on and haven't blocked each other.
- Availability: open to conversation, focusing or away, plus an optional activity (studying, coding, reading, making music…). You set it yourself. It never changes from keyboard activity or tab focus, because people work in other apps. People who are focusing get no intrusive requests.
- Small non-verbal gestures without starting a conversation: wave, nod, smile, raise your cup. They're short, quiet and rate limited.
- Blocking, muting and reporting. A block stops direct interaction on the server, not just on your screen.

### Audio
Each of these has its own toggle and volume:
rain, café ambience, music, white noise and brown noise (built); voice at your table has its own mute; distant traffic (later).

### The laptop
- Sit down and click your laptop: its screen flips up with a small desktop. Apps: music (the shared queue or "just me"), a pomodoro timer, the laptop's own look, games (tavli), and later "regulars" (friends, familiar faces, requests and privacy settings).
- The desktop (laptop update, phase A): pixel icons, windows you drag, resize, stack, minimise and maximise, a taskbar with a café menu, open windows, the timer and a clock, and a fullscreen view. Six original themes (café, classic, platinum, 98 blue, paper, night). Keyboard: alt+1…9 opens apps, alt+w closes, alt+m minimises, alt+. cycles, alt+f fullscreen, esc closes the laptop. On phones every window fills the screen.
- Settings app: theme, text size, motion, system sounds (off by default), reopening windows, opening fullscreen, frame rate while focused, in the background and behind a fullscreen laptop, low power, and a list of shortcuts. Kept in this browser. The full plan for the laptop is in `docs/LAPTOP_UPDATE.md`.
- Everyday apps (laptop update, phase B): notes (folders, search, autosave, a markdown preview, .txt and .md export), tasks (due days, categories, today / open / done, "focus" starts the pomodoro on it), a journal (one entry a day, a mood, search, markdown export), a calendar (month grid, events with times and deadlines, tasks due, reminders shown on the laptop and in the chat while the café is open) and a calculator (buttons and keyboard, recent sums).
- Their data is private. Guests: this browser. Accounts: the server, per item, checked against the connection's account, limited in size (2 MB an account, 2,000 of a kind, 32 kB a note) and rate; the last change to reach the server wins. Signing out removes the account's copy from the browser. Export everything as json, or delete everything here and on the server.

### Aura
- 1 a minute while seated, including in background tabs and in ghost mode.
- Spent on special pieces. No streaks, leaderboards, loot boxes or daily bonuses.
- Guests keep a local balance in the browser. Signed-in accounts keep a server-authoritative balance and inventory: one earning session per account, purchases checked on the server, and specials only shown to others if owned.
- Local progress carries over once to a new account, capped (see REGULARS.md).

### Accounts and privacy
- Guests need nothing. Discord sign-in keeps your look, name, aura and what you own.
- Public profile fields (bio, activity, interests, languages, time here) start empty or hidden, and you choose what to share. Private data (your discord id, sessions, wallet, visit history) is never sent to anyone else.
- Regulars: people you've often shared a table with are remembered for you alone, and you can turn that off or clear it. Friends are opt-in, and there are no public friend counts or rankings.
- Sign out, sign out everywhere, delete your account.

### Multiplayer
- One public room now (cap 40). Later: more public instances, and private invitation-only ones (the room's state lives in one place on the server and has to be split per instance first).
- Accounts, appearances and inventories persist across instances.
- Shared things: the music queue, tavli at each table, a notebook on every table, the pegboard, the record shelf and the mural wall.
- Discord sign-in (built). Invitations: a link to your table that seats whoever opens it there, if a seat is free (built), to paste in Discord or anywhere. Discord presence needs Discord's desktop app or its Activities SDK, which a web page can't reach (later, if ever).
- A connection dropped mid-game keeps its seat and side for a minute and comes back with a key only that tab has, or as the same account (built).

## Non-functional requirements
- Smooth when focused: draws on every display refresh (60 fps or more). Static scenery is merged into one mesh per material, and the shadow map only redraws while someone is moving. Light enough to leave running: 8 fps when the window loses focus. The browser pauses rendering in hidden tabs. Sound and the seated timer keep going.
- Time-based logic catches up in sub-steps after long frames, so throttled tabs don't slow walking down.
- No asset downloads for the core scene. The page works offline after the first load.
- An optional low-power mode with a frame-rate cap.
- No needless polling, database writes or traffic. Aura is written once a minute per seated person, and looks a few seconds after they change.
