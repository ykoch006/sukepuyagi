# the laptop update: plan

This update turns the laptop into a small personal computer from about 2001
that lives in the café. It was written after auditing `main` at `29036c5`,
which has phase A of the regulars update (accounts, the database, server-kept
aura) merged. Phases B–E of the regulars update (ghost mode, blocking,
friends, profiles, gestures) aren't built yet. Where this file and the code
disagree, the code wins.

Status in the tables: ✅ built and checked · 🟡 built, needs a manual or
external check · ⬜ not started · 🔗 waits on another piece of work.

## 1. audit: what's there

### the laptop today

- `src/laptop/laptop.ts` (~280 lines). It's built around the markup in
  `index.html`: a lid that flips up with CSS (`.laptop`, `.lid`, `.base`), and
  a display with a top bar (name, timer, clock, close) and a dock along the
  bottom.
- **Apps:**
  - **music:** the room's shared queue or "just me", the café tapes, youtube
    search. Its insides are wired up in `main.ts`, and the youtube player
    floats over the `.ytSlot` or `.ytCorner` element.
  - **timer:** the pomodoro, in `laptop/timer.ts`. It keeps time by the clock,
    so it stays right in background tabs and across reloads, and it shows in
    the café while the laptop is shut.
  - **look:** wallpaper (presets, a colour or a picture), lid colour, sticker
    and highlight. It's kept in `localStorage` (`sukepuyagi.laptop`) by
    `laptop/kit.ts`. The lid and sticker travel in your look, so the room sees
    them. The wallpaper tints the light your screen throws on the table.
  - **games:** tavli (`tavli/board.ts`). The server checks every move, with
    one board per table.
- Only one app shows at a time, filling the screen. There are no windows, no
  focus and no z-order. The open app isn't remembered across reloads.
- The laptop only opens while you're seated. Esc closes it. It closes the look
  panel, sound mixer and chat when it opens, and the café camera moves to look
  at it.

### things that can be reused

| system | where | reused by |
|---|---|---|
| accounts, sessions, `prefs` table (private json per account) | `server/store.mjs` | cross-device settings and app data (notes, tasks…) |
| server aura, `owned` inventory, purchases in a transaction | `server/store.mjs`, `shared/aura.json` | chassis, themes, screensavers in the shop |
| per-table server state with checked moves (tavli) | `server.mjs`, `shared/tavli.ts` | chess and reversi at your table |
| table notebooks, the pegboard (notes with pinned drawings) | `corner.ts`, `server.mjs` | guestbook, sharing from paint |
| the mural's stroke engine (brushes, seeded grain) | `mural/paint.ts` | paint |
| music queue, café tapes, youtube screen, records played lately | `main.ts`, `music/` | playlists, favourites, mixtapes, history |
| pomodoro | `laptop/timer.ts` | the focus app |
| account tab, `createAccountPane` | `src/account.ts` | settings › account |
| frame-rate cap (unlimited focused, 8 fps in the background) | `cafe/cafe.ts` | settings › graphics, low-power mode |

### dependencies

```
desktop (A) ── everything else runs in its windows
  ├─ prefs store (A) ── settings, every productivity app (B)
  │     └─ server sync (account prefs) ── needs only regulars A (built)
  ├─ productivity (B): notes, tasks, journal, calendar, calculator, focus, stats, files
  │     └─ stats needs per-visit history on the server (new table)
  ├─ social (C): 🔗 regulars B (block, ghost) and C (friends, profiles)
  │     ├─ mail, postcards: friends + block + server mailbox (new tables)
  │     ├─ sessions: 🔗 more than one room (instances) – the server has one
  │     └─ noticeboard: admin role (accounts.role exists)
  ├─ creative (D): photo mode ── album (IndexedDB) ── postcards (C)
  │     mixtapes ── music references, friends for gifting
  ├─ games (E): chess and reversi follow tavli's per-table pattern
  └─ customisation (F): owned inventory, the room's laptop model (cafe.ts)
```

## 2. architecture

### the desktop (phase A)

- **App registry** (`src/laptop/os/apps.ts`). Each app has an id, a title, a
  pixel icon, a default window size and a `mount(body)` that's only called
  the first time the app opens. New apps can come in with a dynamic
  `import()`, so they don't add to the first page load. The four existing apps
  register with the sections already in `index.html`, so their wiring in
  `main.ts` keeps working.
- **Window manager** (`src/laptop/os/windows.ts`):
  - every app gets a frame with a title bar and minimise, maximise and close
    buttons
  - drag by the title bar, resize from the corner, click to focus and bring
    it forward
  - window positions are kept as fractions of the desktop, so they still fit
    when the browser window changes size
  - phones (under 720 px) always show windows maximised, with no dragging
  - the pure geometry and stacking code is in `os/geometry.ts`, with node tests
- **Desktop and taskbar** (`src/laptop/os/desktop.ts`): icons on the desktop,
  and a taskbar with a "café" menu, a button per open window, the pomodoro,
  the clock, a fullscreen toggle and "close lid". The youtube player follows
  the music window while it's frontmost, and otherwise goes to the corner, as
  before.
- **Themes** (`src/laptop/os/themes.ts`). Each theme is a set of CSS variables
  on the laptop element: window face, title bar, borders (flat or bevelled),
  text and accent. They're original, inspired by the period rather than copied:
  - **café**: today's dark look, kept as the default
  - **classic**: a grey bevelled desktop of the late nineties
  - **platinum**: pale grey with pinstripes, like the old mac desktop
  - **98 blue**: navy and teal, after the japanese pcs of the time
  - **paper**: cream and ink
  - **night**: dark, high contrast
- **System sounds** (`os/sounds.ts`): short synthesised ticks for opening,
  closing and minimising, and a small chime when the lid opens. They're off by
  default and follow the master sound setting.
- **Shortcuts**, while the laptop is open and you're not typing in a field:
  - `alt+1`…`alt+9` open the desktop apps in order
  - `alt+w` closes the front window, `alt+m` minimises it
  - `alt+.` brings the next window forward
  - `alt+f` toggles fullscreen
  - `esc` closes the laptop, as before
- **Fullscreen** lets the laptop's screen fill the page. While it does, the
  café behind is drawn at a lower rate, because it can barely be seen.

### personal data and where it lives

| kind | example | guest | signed in |
|---|---|---|---|
| **local only** | wallpaper picture, photo album (big) | browser (`localStorage`, IndexedDB) | browser; a picture never leaves it |
| **private, synced** | desktop layout, settings, notes, tasks, journal, calendar | browser | server `prefs`/new tables, only ever sent to that account |
| **private, between two people** | mail, postcards, gifted mixtapes | — (needs an account) | server, sent only to the sender and the recipient; block checked |
| **public** | profile fields, webring entries, your laptop's chassis and sticker | your look (as now) | server, on purpose, with moderation |
| **shared live** | chess and reversi at a table, guestbook (the pegboard), table focus sessions | server memory, as for tavli now | same |

Phase A brings in `src/laptop/os/store.ts`. It's one interface for personal
data, with a key, a fallback and a debounced save. Its first backend is the
browser. Phase B adds a second backend for signed-in people: the server's
`prefs` row, plus tables for notes and the other apps. Changes are sent at
most every few seconds and checked against the account on the server. The
apps don't change when that arrives. The two backends merge by last write per
key; that rule is worked out in phase B.

#### how it was built (phase B)

Settings and the desktop layout still stay in the browser. The apps' data
goes through `src/laptop/os/vault.ts` instead:

- **Items.** Every note, task, journal day, event, and the calculator's
  history is one item: a kind, a random id, and a body that only the app
  reads. Each app checks what it reads back, since storage can hold anything.
- **Guests.** Items are kept in `localStorage` under `sukepuyagi.vault.guest.*`.
- **Accounts.** Items are kept on the server in an `items` table keyed by
  (account, kind, id). The server gives every change it accepts the account's
  next revision number. A device asks for everything after the last revision
  it saw, so a deletion travels as a body of `null`. The last change to reach
  the server wins. Unsent edits in a browser aren't overwritten by a pull.
- **The account comes only from the connection.** An `account` or `owner`
  field in a message is ignored, and guests are turned down.
- **Limits.** Only known kinds are kept. An item's size is capped by kind
  (32 kB for a note) and an account's by total (2 MB). There's a cap of 2,000
  live items of one kind, at most 25 items in a put, and pulls are paged at
  about 200 kB. Puts and pulls have their own rate limit by count and by
  bytes. Only a put may be bigger than the old 2 kB message limit (48 kB);
  anything else that big still closes the connection.
- **This browser's copy.** It's named by a hash the server sends (`you.key`),
  which says nothing about the account. The first sign-in in a browser moves
  the guest's items into the account. Signing out sends what's waiting first
  (for up to 4 s), then removes the account's copy. Deleting the account or
  "delete everything" removes the server's rows too.
- **Markdown preview.** It builds elements with `textContent` and never uses
  `innerHTML`. Links open only `http:` and `https:` pages, in a new tab with
  `noopener noreferrer`.
- **The calculator.** It parses sums itself and never calls `eval`.

### settings

The settings app gathers what's currently scattered, without taking
frequently used controls away from the café HUD: sound, names, view and the
account all stay where they are.

| category | phase A | later |
|---|---|---|
| appearance | theme, text size | icon themes, cursors, window colours (F) |
| desktop | system sounds, restore windows, open fullscreen | screensaver (F) |
| graphics | frame-rate cap when focused, in the background, and with the laptop fullscreen; low-power mode | render scale |
| accessibility | reduced motion (off, on, or follow the system), text size | high contrast theme |
| controls | the keyboard shortcuts | rebinding |
| account | where your data lives; a link to the account tab | export and delete everything (B) |
| notifications, privacy, social | — | 🔗 regulars B/C |

### security rules every later phase keeps

- Every private read or write checks the account on the server, and nothing
  takes an account or owner from the client.
- Mail and postcards check block and friend status on the server, are rate
  limited per account, and are sent only to their two people.
- The webring only accepts `https:` links, rejects `javascript:` and `data:`,
  never embeds a submitted page, opens links with `rel="noopener noreferrer"`,
  and holds new links until an admin approves them.
- The terminal is a lookup table of made-up commands. It never runs `eval`,
  never sends a command to the server, and never prints other people's data.
- Photo mode only reads the café's own canvas. It never touches the screen,
  the camera or other tabs, and it leaves out ghosts and people you've blocked
  (once those exist).

## 3. acceptance criteria

### phase A: desktop foundation

| criterion | status |
|---|---|
| the lid still flips up as before, the camera still turns to the laptop, and esc still closes it | ✅ |
| desktop icons for every app; double-click (or tap) opens it | ✅ |
| windows: open, close, minimise, maximise, drag by the title bar, resize from the corner, click to focus and stack | ✅ |
| taskbar: café menu, a button per open window (click to minimise or bring forward), timer, clock, fullscreen, close lid | ✅ |
| music, timer, look and tavli work unchanged inside windows; youtube follows the music window, or sits in the corner | ✅ |
| themes switch at once and are remembered | ✅ |
| system sounds are off by default, and quiet when on | 🟡 off by default and wired up; not listened to yet |
| window layout and open windows are remembered across reloads, and reopened when the laptop opens (if restore is on) | ✅ |
| fullscreen laptop view, with the café behind drawn at a lower rate | ✅ |
| shortcuts work while the laptop is open, and never while typing | ✅ |
| on phones, windows always fill the screen and the taskbar scrolls | ✅ in a 375 px viewport · 🟡 on a real phone (touch dragging, the soft keyboard) |
| settings: theme, text size, sounds, restore, frame-rate caps, low power, reduced motion, shortcuts list | ✅ |
| frame-rate caps and low power change the café's real frame rate | ✅ the café's loop is given the right caps in every case (checked in the browser, the arithmetic has node tests) · 🟡 the resulting frame rate not measured: the test browser runs in the background and throttles drawing |
| geometry and stacking logic has node tests | ✅ |
| the first page load grows by less than 10 kB gzipped | ✅ about 8.1 kB (see the phase A note below) |

#### phase A note (what was checked, 2026-12-10)

- in the browser (1280×800 and 375×812): the lid opens; the default music
  window is placed; icons open apps; windows stack in order; title-bar drag
  and corner resize move exactly as far as the pointer; alt+1…9, alt+m,
  alt+., alt+w, alt+f and esc; the look app changes the wallpaper; tavli's
  board paints in its window; the video sits in the music window when it's in
  front and in the corner when it's behind or minimised; the layout comes
  back after a reload; the classic theme; settings loads on first open.
- not checked: hearing the system sounds, a real phone, a real measured frame
  rate (above), screen readers.
- size: the main script grows from 793.7 kB to 812.1 kB (224.1 to 230.9 kB
  gzipped); the stylesheet by about 1.3 kB gzipped; settings is its own
  3.1 kB chunk, fetched the first time it opens.
- the laptop's settings and layout are kept in this browser only
  (`sukepuyagi.settings`, `sukepuyagi.desk`). keeping them on the server for
  accounts comes with phase B's synced data.

### phase B: productivity

| criterion | status |
|---|---|
| notes: create, rename, delete, folders, search, autosave, markdown preview, export .txt and .md | ✅ |
| tasks: add, edit, complete, optional due date, categories, today view, done history, "focus on this" starts the pomodoro | ✅ |
| journal: one entry a day, browse, search, optional mood, export; never leaves your account | ✅ |
| calendar: month and day views, personal events, deadlines, reminders while the café is open | ✅ (a month grid with the chosen day beside it, rather than a separate day view) |
| calculator: buttons and keyboard, history | ✅ |
| focus: per-session goals, a table focus session (opt-in, server-timed), optional "focusing" status 🔗 regulars B | 🟡 goals ✅ (said back when the focus ends, in the chat and a notice) · table sessions and the status 🔗 regulars B |
| statistics: time in the café, focus time, sessions, visits, aura earned, daily and weekly charts; private | ✅ counted in each browser and kept as a private vault item per browser (`stat`), added up across an account's browsers; tiles for today and 7 days, two 14-day charts with a tip per bar, a table view · aura earned is shown on the wallet, not repeated here |
| files: a folder view over notes, journal, photos, mixtapes, postcards, exports | 🟡 notes (with their folders), journal, tasks and calendar; search; open in their app; export everything · photos, mixtapes and postcards join when they exist |
| synced for accounts across devices; local for guests; export and delete everything | ✅ server and store with node tests; in the browser: guest things moved in on sign-in, a second session saw them and added one, it arrived after "come back here", an edit made just before signing out arrived, signing out wiped the browser's copy, signing back in restored it, export and delete everything (on the server too) · 🟡 real discord sign-in, turso, and two real devices not tried |

#### phase B note (2026-12-10)

- tests: `test/vault.test.mjs` covers the item checks, the store (revisions,
  deletes, accounts kept apart, room per account, per-kind caps, paging,
  account deletion) and the socket (guests refused, owner fields ignored,
  sizes, rate limit, forget). `test/apps.test.mjs` covers the calculator,
  markdown and dates.
- in the browser: every app as a guest; reminders appear in a notice on the
  laptop, because the chat is shut while the laptop is open; the phone layout.
- size: first load +3.9 kB gzipped (vault, reminders, icons) and +1.4 kB of
  styles; each app is a 1.5 to 2.6 kB chunk, fetched when first opened.
- left for later in this phase: table focus sessions and the "focusing"
  status (they wait on regulars phase B for statuses).

#### phase B, the rest (2026-12-10)

- desktop folders (asked for alongside): new folder from the start menu or a
  right-click, rename (F2), delete (apps go back on the desktop), drag apps in
  and out, "put in" from the menu, keyboard menu (menu key, shift+F10). Kept
  as a `pref` vault item, so they follow an account. `test/folders.test.mjs`.
- statistics don't need a server table after all: each browser counts its own
  minutes (here, seated, focusing), visits and finished focus sessions, and
  keeps them as one private vault item; the app adds them up. Counts are
  capped per day when read, so a doctored item can't show more than a day.
  `test/stats.test.mjs`.
- in the browser: folders made, renamed, filled by drag and by menu, emptied,
  restored after a reload; files opened a note in notes; stats with two weeks
  of made-up counts; a one-minute focus with a goal ended with "focus done:
  read chapter 3" and one more session.

#### still to do after this round (2026-12-10)

phases C (waits on regulars B and C), D, F and G are not started. phase E's
table games don't survive a reconnect yet.

### phase C: social 🔗 regulars B and C

| criterion | status |
|---|---|
| regulars app: friends, familiar faces, requests, availability, join a friend, ask for a seat, privacy | 🟡 friends, requests (ask someone here; accept, turn down, cancel, remove), block (they can't ask again), a status and message seen by friends only, which table a friend is at, ghost mode decided on the server; `test/friends.test.mjs` covers the store and the socket · familiar faces (20+ minutes at the same table in the last 60 days, never while invisible), join a friend (a free seat at their table), ask to sit with them first (they say yes or not now; one ask per two minutes) ✅ · not tried with real discord accounts |
| mail: friends only, offline delivery, inbox, sent and archived, unread dot, mail off, block and report | ✅ kept in the store (`mail`), friends only and never across a block (checked on the server), 40 a day, 300 in an inbox; read, archive, delete (each side its own), reply, mail off, report · `test/social.test.mjs` · not tried in a browser |
| postcards: a design, an album photo, a message, a stamp; sent to a friend, collected | 🟡 six original designs, six stamps, 280 characters, sent as mail and collected under "postcards" · an album photo waits for photo mode (D) |
| profiles: edit yours; view others within their privacy settings | 🔗 |
| guestbook: the pegboard in a window: read, write, pinned drawings, report | ✅ the pegboard's notes: read, write with a colour, take yours down, report (signed in); admins can take any down · not tried in a browser |
| sessions: public rooms, private rooms, invite, join, occupancy | 🔗 instances (not built) |
| noticeboard: announcements written by admins only, events with reminders | ✅ admins (role `admin` on the account, checked on the server) post and take down; an event goes in your calendar with a reminder; admins look at reports and close them here · not tried in a browser |
| language exchange: speak, learning, open to practise; discovery respects block and privacy | 🔗 |

### phase D: creative

| criterion | status |
|---|---|
| photo mode: hide the HUD, move the camera a little, filters (original, 35mm, minidv, vhs, early digital, black and white), date stamp, watermark; only the café canvas | ⬜ |
| album: kept in IndexedDB, download, attach to a postcard | ⬜ |
| mixtapes: pick tracks (tapes and youtube references only), order, name, cover, gift, play, share with the table | ✅ name, up to 20 tracks (café tapes and youtube songs the café played lately, ids only), reorder, a cassette cover (colour, ink, pattern, label), kept as a private vault item (`mix`), put on in the café queue (its usual per-person limit applies), gifted by mail (checked on the server with `shared/mixtape.ts`) and kept from the mail · other phase D items deferred |
| paint: pencil, brush, eraser, fill, shapes, palette, undo and redo, save, png export, pin to the pegboard | ⬜ |
| webring: submit (https, checked, held for approval), cards and 88×31 buttons, categories, random, previous and next, favourites, report | ⬜ |
| receipts: one per visit (date, drink, room, length, aura), a note, export; nobody else's data | ⬜ |

### phase E: games and personality

| criterion | status |
|---|---|
| solitaire (klondike), minesweeper (three sizes) | ✅ draw 1 or 3, undo, double-click to the foundations, finish by itself · first click never a mine, flags, chords, keyboard play, best times kept privately |
| chess and reversi at your table, checked by the server, survive a reconnect, plus a local computer opponent | 🟡 against the computer ✅ (three strengths for chess, take back, resign, promotion choice) · the rules are in `shared/` with tests (chess move counts from the start match the known 20 / 400 / 8902) · at a table ✅ the server checks each move with the same rules (`server/tablegames.mjs`, `test/tablegames.test.mjs`); tried in the browser against a second connection, and a move made out of turn was refused · surviving a reconnect ⬜ (like tavli, leaving hands the win to whoever stayed) |
| tavli unchanged | ✅ (in a window) |
| a virtual pet that can't die or sulk, with persistent state and cosmetic unlocks only | ✅ three kinds; needs stop at a floor; away more than six hours, it slept · cosmetic unlocks wait for the shop (F) |
| terminal: made-up commands, easter eggs, no eval, no private data | ✅ a fixed table of commands over your own apps and folders; tab completion and history; tests try `rm -rf /`, `__proto__`, `$(…)` |
| no game earns aura faster than sitting | rule |

### phase F: customisation

| criterion | status |
|---|---|
| chassis models seen on your table by everyone (original designs) | 🟡 five original chassis on your own screen (classic, slim, rounded, rugged, retro beige) · seen by others at your table ⬜ (the café still shows the lid colour and sticker) |
| keyboard, bezel, stickers and their placement, cursors, icon themes, boot animation and sound | ✅ key colours, bezel colour, up to three bezel stickers, four icon styles, three pixel cursors, two new wallpapers, a boot screen (its sound follows settings › sounds) · sticker placement is fixed (bottom left of the bezel) |
| screensavers that stop drawing when the tab is hidden or the laptop is shut | ✅ drifting clock, starfield, steam, bouncing cup; 20 frames a second at most, half resolution, off when hidden or shut, gone at any touch; reduced motion shows the clock only |
| the basics free, extras bought with aura through the existing inventory | ✅ six shop pieces in `shared/aura.json`, bought with the same `buy` as hats (checked on the server when signed in) · tried in the browser on this machine only |

### phase G: final integration

| criterion | status |
|---|---|
| music: playlists, favourites, history, café radio, local files, per-source volume | ⬜ |
| picture-in-picture (document pip where supported, a small fallback otherwise), drawn at a low resolution | 🟡 video picture-in-picture of the café at 320 px wide and 4 frames a second, kept drawing while the tab is hidden (as often as the browser lets a hidden tab, about once a second); the button hides where the browser can't do it (firefox) · no fallback window yet · frame copying checked, the popped-out window not seen (this browser pane has no picture-in-picture) |
| accessibility pass; performance profiled over hours; multiplayer, security, persistence and mobile tests | 🟡 new server tests: game resume (only its own key or account), voice relay (same table, both opted in, never between blocked people, cleaned, rate limited), invitation links · frame-rate caps were already in settings · mobile and hours-long profiling not done |
| voice at your table | ✅ opt-in, peer to peer, mute, ends when you leave the seat; the server only relays setup between allowed pairs · not tried with two real microphones |
| white and brown noise | ✅ two more mixer channels, generated in the browser, off by default |
| game reconnection | ✅ chess, reversi and tavli: a dropped player's seat and side wait a minute (`RESUME_MS`); after that the one who stayed wins as before |
| public and private instances; discord invitations and presence | 🟡 an invitation link seats people at your table · instances and presence deferred (see SPEC) |

## 4. risks, limits and outside setup

| risk or limit | what we do |
|---|---|
| `localStorage` is about 5 MB in all; photos and drawings won't fit | album and paintings go in IndexedDB; the server only keeps postcard photos, small and capped |
| the free turso tier: writes per month | app data saved at most every few seconds, only when changed; measure before phase B ships |
| document picture-in-picture is chromium-only | fall back to a small floating view inside the page, plus the tab title |
| internet radio and youtube terms | stream urls and video ids only, never downloaded or proxied; stations limited to ones whose terms allow embedding |
| the page load growing | every new app behind `import()`; measure the bundle at each phase |
| youtube's `iframe_api` script runs in the page (it could read session tokens) | the postMessage swap from regulars phase B is still to do |
| the room's laptop model needs new chassis geometry | built in `cafe.ts` from boxes, like the rest of the room; original shapes only |
| outside setup | none for phase A. Later: radio stream urls, and admin accounts (the `role` column) for the noticeboard and webring approval |
