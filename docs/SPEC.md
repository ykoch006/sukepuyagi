# sukepuyagi — specification

A permanently night-time virtual Japanese café. People come here to work on their own things and can talk to others casually. Working comes first and gaming second. The page has to be comfortable left open in a background tab for hours.

## Visual direction

- Built on the `/drive` look from the portfolio site (`my-portfolio/app/drive`). Low-res render target scaled up with nearest filtering, film grain, 4×4 ordered dither to about 5 bits per channel, colour grade and vignette.
- Retro, low-poly, flat-shaded Lambert materials. All geometry and textures are procedural (canvas pixel textures).
- Traditional Japanese café with contemporary touches: wooden furniture, noren, paper lanterns, a back bar and an espresso machine.
- Always night. Warm light inside, a dark wet street and rain outside.
- Minimal lowercase interface: plain words over the canvas, a surface only where controls need one. No SaaS dashboard look, rounded cards, gradients or decorative chrome.

## Features

### Characters
- Everyone is a cat-headed patron: a faceted low-poly head that tapers to the chin, pyramid ears and a flat pixel face, on the slim `/drive` gumdrop body with stubby arms and paws. The design is original and not taken from any existing game.
- Customisable fur colour and markings, ear shape, face and clothing (hairstyles become head pieces and hats).
- Modular clothing and accessories.
- Outfits inspired by popular anime and TV, made only from original or properly licensed assets.
- Walking, climbing onto a seat, sitting and working animations.

### Seating
- No WASD movement. You pick a seat and your character walks to it, routing around furniture.
- You can ask for an extra chair at an occupied table.
- When no physical chairs are left, overflow users appear as translucent ghosts.

### Ghost mode
- A private focus mode: you don't see other people and they don't see you.
- Ambient sound and Aura earning keep working.

### Communication
- Real-time text shown mostly as speech bubbles above characters.
- An optional collapsible history, so messages aren't missed while you're working in another app.
- Conversations per table, plus optional private messages.
- Opt-in voice chat.
- An availability status: focusing, or open to talk.
- Blocking, muting and reporting.

### Audio
Each of these has its own toggle and volume:
rain, café ambience, distant traffic, white noise, brown noise, user-supplied music and voice chat.

### Aura
- Earned passively from time spent in the café, including background sessions.
- Spent on cosmetics.
- Persistent inventory and character customisation.
- Balances are server-authoritative, and duplicate sessions can't earn twice.

### Multiplayer
- Public café instances, and private invitation-only instances.
- Accounts, appearances and inventories persist across instances.
- Discord sign-in and invitations, plus Discord presence where the platform allows it.

## Non-functional requirements
- Light enough to leave running: 30 fps cap when focused, 8 fps when the window loses focus. The browser pauses rendering in hidden tabs. Sound and the seated timer keep going.
- Time-based logic catches up in sub-steps after long frames, so throttled tabs don't slow walking down.
- No asset downloads for the core scene. The page works offline after the first load.
