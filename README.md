# Gym TV

A self-hosted Push / Pull / Legs workout player for the home-gym TV, driven entirely by the TV remote.
Pick a day and it builds the session from your equipment, shows each exercise's start/end poses
(alternating at rep tempo), runs get-ready / rest timers with beeps, and logs weights and reps so
next session's targets progress automatically (double progression).

```
Home ──OK──▶ Preview ──OK──▶ Player ───────────────▶ Summary
(Push/Pull/   (swap, shuffle,  OK = set done → rest   (PRs, next
 Legs)         Quick/Std/Long)  rest runs out → next   targets,
                                BACK = pause menu       rate it)
```

## Quick start

```bash
npm install
npm run dev            # API on :8787, TV UI on :5173 (proxying /api)
```

Open <http://localhost:5173>. Arrow keys / Enter / Escape behave exactly like the remote's D-pad / OK / Back.

## Running it for real

```bash
docker build -t gym-tv .
docker run -d --name gym-tv -p 8787:8787 -v gym-tv-data:/data --restart unless-stopped gym-tv
```

Everything persistent lives in `/data`: the SQLite database, its automatic copies in `/data/backups`
(see [Backups](#backups)) and optional photo overrides.
Without Docker: `npm ci && npm run build && npm start`.

### Deploying to the homelab over SSH

`npm run deploy` builds locally, rsyncs only what the server runs (`dist/`, `drizzle/`, `src/{core,data,server}`,
`package*.json`) to `tom@192.168.0.113:/var/www/workout`, runs `npm ci --omit=dev` there, restarts the `gym-tv`
service and checks `/api/health`. `data/` (the database) and `node_modules/` on the server are never touched.
Override with `DEPLOY_HOST`, `DEPLOY_DIR`, `DEPLOY_SERVICE`, `DEPLOY_PORT`; preview with `npm run deploy -- --dry-run`.

One-time server setup: Node 24+, `mkdir -p /var/www/workout/data`, then install
[`deploy/gym-tv.service`](deploy/gym-tv.service) (instructions at the top of the file).

> **No authentication.** It's built for a trusted LAN. If you expose it beyond that, put it behind your
> reverse proxy's auth.

## TV setup (TCL Google TV + Fully Kiosk Browser)

1. **Device check first.** Open `http://<server>:8787/tv-check.html` on the TV. Press every remote button, press
   OK once (it should beep), press Back a few times, and leave it open 20 minutes. It shows which key codes
   arrive, whether Back comes through as a `popstate`, the viewport size and DPR, and whether the screen stays on.
   If anything differs from what [`keymap.ts`](src/client/input/keymap.ts) expects, adjust it there.
2. Install **Fully Kiosk Browser** from the Play Store and set:
   - *Start URL*: `http://<server>:8787/`
   - *Fullscreen mode*: on
   - *Keep screen on*: on (stops Google TV's ambient screensaver mid-rest)
   - *Autoplay videos/audio*: on
   These are free features; Kiosk Mode / Screensaver / Remote Admin need PLUS and aren't required.
3. Launch on boot: some TCL Google TVs also need
   `adb shell appops set de.ozerov.fully APP_AUTO_START allow`.
4. Long-pressing Back opens Fully's own menu, so the app never uses long-press Back.

Over plain HTTP the Wake Lock API isn't available (it needs a secure context), so Fully's *Keep screen on*
is what keeps the TV awake. If you serve the app over HTTPS, Wake Lock works too.

## On a phone

Open the same address on a phone and the app lays itself out for a hand instead of a room: one column,
controls under the thumb, pages that scroll. Nothing changes on the TV.

- **The players** get on-screen controls for what the remote does: a big button for OK (*Start now* / *Set done* /
  *Start next set*), − / + beside the weight and the logged reps (◀ ▶ and ▲ ▼), and a menu button for BACK.
  Pause menu, swap list and "End this workout?" are sheets you tap. The screen stays awake while a workout or
  stretch is running.
- **Everywhere else** screens stack into one column, lists scroll with the page, and each screen has a back
  chevron. Remote-key legends are hidden. On the Summary every exercise has its three rating buttons
  (*Step back* · *Hold* · *Good*) under it.
- **Add it to the Home Screen** (Safari: Share → *Add to Home Screen*) and it opens full screen with its own icon.
  Opening it always lands on Home; a workout in progress is one tap away on **Resume**.

Things to know:

- **Staying awake needs HTTPS.** Browsers only allow it on a secure address. `tailscale serve` (below) gives you
  one; over plain `http://192.168…` the phone dims and locks on its usual timer.
- **Beeps follow the ringer switch** on an iPhone. With the switch on silent there are none. They play over
  your music rather than pausing it.
- **It needs the connection** to open and to plan a session. A workout already on screen rides out dropouts:
  every set is kept on the phone and sent when the server answers again ("Offline" shows in the header).
- **Portrait is the designed layout.** Turned sideways it still works; it scrolls.
- A phone and the TV each remember their own profile.

### Reaching it away from home (Tailscale)

The app has no login and should stay off the public internet. [Tailscale](https://tailscale.com) puts the phone
and the homelab on a private network, and gives the app the HTTPS address the screen-awake feature needs:

1. On the homelab: install Tailscale and sign in (`tailscale up`).
2. In the Tailscale admin console, on the **DNS** page: turn on **MagicDNS** and **HTTPS Certificates**.
3. On the homelab: `tailscale serve --bg 8787` (with `sudo` if it says access denied). It keeps running across
   reboots. `tailscale serve status` shows the address, `https://<machine>.<tailnet>.ts.net`.
4. On the phone: install Tailscale, sign in to the same account, open that address in Safari and add it to the
   Home Screen.

Only devices signed in to your tailnet can open it. To stop: `tailscale serve reset`.

## Using it with the remote

| Screen | ◀ ▶ | ▲ ▼ | OK | Back |
|---|---|---|---|---|
| Home | choose day | move | plan workout | — |
| Preview | length / shuffle | move through exercises | Start, or options on a row (swap / favourite / never suggest) | home |
| Player: get ready | weight | — | start now | pause menu |
| Player: work | weight | — | **set done** | pause menu |
| Player: rest | weight | reps | start next set now | pause menu |
| Pause menu | — | move | Resume · +30 s · skip set/warm-ups/exercise · swap · end | resume |
| Summary | rate the focused exercise: Step back · Hold · Good | ▲ from Done to the exercises, ▼ back | Done: home | leave |
| Progress | switch view (Lifts · Consistency · Sessions · Muscles) | Lifts: pick an exercise | — | home |
| Who's training? | ▶ Delete | move | choose that profile | back (if someone is already chosen) |
| New profile | move across the letters | move | type the letter · Done | cancel |

The normal flow needs only **one OK per set**: the log is pre-filled with the target and auto-saves when rest
ends. If you missed reps, press ▼ while resting. Leaving mid-workout is safe: Home shows **Resume**, a reload
restores the exact set and remaining rest (paused), and walking away for a long time advances one phase then
pauses.

### Rating an exercise

Progression adds a rep or weight every session unless you say otherwise. On the Summary, ▲ moves from Done
onto the exercises and ◀ ▶ rates the focused one; its "Next:" line changes on the spot.

- **Good** (the default, also when you rate nothing): progress as usual.
- **Hold**: next time, the same weight for the reps you just did.
- **Step back**: one rep fewer on every set. Already at the bottom of the rep range, it drops to the next
  lighter weight you can load instead, one rep under what would match the weight you just lifted
  (155 × 5 becomes 135 × 9).

A rating steers that exercise's next session only, and the Preview marks it ("Holding", "Step back").
Changed your mind the next day? Open the workout from History and rate it again.

## Profiles

Everyone who trains gets a profile: their own history, progress, "Next up", favourites and bans, and their own
personal settings. The first profile is **Tom** and owns everything logged before profiles existed.

- **Switching.** Home shows whose it is ("What are we training, Tom?") and the last button on the bottom row
  opens **Who's training?**. Once there are two or more profiles, that picker also appears when the app loads
  and after about ten minutes without a key press, with the last-used profile already focused (one OK).
  It never interrupts a workout or stretch in progress. With a single profile it never shows.
- **Adding.** *Add profile* opens a letter grid for the remote (up to 12 characters, 6 profiles). A new profile
  starts with the personal settings of the profile it was created from, an empty history, and the library's
  starting weights: adjust them in the player and progression follows the logs from then on.
- **Removing.** ▶ on a row, then confirm. Everything that profile logged is deleted for good; the server copies the
  database aside first (see [Backups](#backups)). The profile in use and the last remaining one can't be removed.
- **What is shared.** The gym itself: equipment owned, bar and plates, dumbbell step, MX 4800 stacks, and your
  own exercise photos. Change it once and it applies to everybody. Everything else in Settings (main lifts,
  timers, progression jumps, stretch holds, default length, sound) is per profile.

Each device remembers its own profile, so a phone can stay on one person while the TV asks.
Profiles keep data apart; they are not a login (see the note on authentication above).

## Customising

- **Settings screen** (also from a phone, see [On a phone](#on-a-phone)), in two groups. *Yours*: session length,
  timers, stretch holds, sounds, main lifts per day, progression jumps. *The gym, shared by every profile*:
  equipment toggles (dumbbells, pull-up bar and dip bars are already in the library, just switch them on; the
  cable attachments are the straight bar, rope, V-bar, ankle straps and ab crunch strap), plate inventory (it
  starts as 2 × 45, 2 × 25 and 4 × 10 lb: set it to the plates you own, since every planned bar weight and
  every ◀ ▶ step in the player comes from it), bar weights, dumbbell step, MX 4800 plate size / max per station.
- **Your own photos**: drop `0.jpg` (start pose) and `1.jpg` (end pose) into `/data/media-overrides/<exercise-id>/`
  (ids are in [`src/data/library.ts`](src/data/library.ts)). They replace the stock photos, which is the best
  way to get the actual MX 4800 stations on screen.
- **Exercises and day templates** are code: [`src/data/library.ts`](src/data/library.ts) and
  [`src/data/templates.ts`](src/data/templates.ts). After adding an exercise, run `npm run fetch-media`.

## How it works

| Piece | Where | Notes |
|---|---|---|
| Domain core (pure, no I/O) | `src/core/` | generator, double progression, plate DP solver, session state machine, summary, progress stats; shared by client and server |
| Data | `src/data/` | ~85 curated exercises (equipment requirements as AND-of-ORs), PPL slot templates |
| API | `src/server/` | Hono + Drizzle + SQLite, zod-validated, `{ success, data, error }` envelope, repositories |
| TV UI | `src/client/` | React + Tailwind v4, 10-foot UI scaled from the viewport, Norigin spatial navigation for menus; a `phone:` variant re-lays it out for a hand |
| Media | `public/media/` | start/end frames from free-exercise-db, normalised to 900×600 WebP by `npm run fetch-media` |

- **Profiles** are enforced in the repositories, not in the services. Every request to a profile's data carries
  an `x-profile-id` header; a middleware resolves it and hands the handlers repositories that can only see that
  profile's rows (another profile's session id is simply a 404). Without the header a request is accepted only
  while a single profile exists, and refused (`profile_required`) once there are two: it is never guessed.
  `/api/profiles`, `/api/media` and `/api/health` are not scoped. Settings are stored in two halves, a shared
  `gym_settings` row and a `profile_settings` row per profile, but always travel as one `Settings` object.
- **Phone mode** is one CSS switch (`@custom-variant phone` in `src/client/styles/index.css`): viewports up to
  640 px wide, plus phones turned sideways. A TV can't match it. Existing elements only gain `phone:` classes, and
  phone-only controls are plain buttons that the TV never renders, so the D-pad can't land on them. In the players,
  keys and taps call the same named intents (`Player.tsx`), so a tap can't behave differently from its key.
- The **player** is a pure reducer: every event carries `now`, timers are deadlines (never tick counting), and each
  revision is mirrored to localStorage and saved to the server (stale revisions get a 409).
- The **generator** keeps 1–2 fixed anchor lifts per day and fills accessory slots with a seeded, weighted pick:
  favourites up, recently used down (graded over the last three sessions of that day), banned out, no repeated
  movement family, and slots that relax rather than fail when equipment is missing. If a slot would repeat last
  session's exercise anyway, related variations and the slot's wider movement pattern rotate in. Sessions are
  trimmed by priority to fit Quick / Standard / Long, then the accessories are shuffled (anchors stay first;
  finisher and core stay last). Weighted crunches close Push and Pull from Standard up; on Legs the ankle-strap
  kickback takes turns with the leg curl, and abs are a Long-only extra there.
- **Progress** (`GET /api/stats`, pure functions in `src/core/stats/`): estimated 1RM and top set per lift with PRs,
  a 26-week heatmap and weekly streak (in the TV's time zone), workout length and volume per day, and working sets
  per muscle over the last four weeks. Charts are static SVG, no chart library.
- **Progression** works from the **top set**: the heaviest weight that reached the bottom of the rep range, not
  the first set. If that weight wasn't done for every planned set (you raised it partway through), the next session
  does all sets there at the reps you hit (badge "Top set"). Otherwise: hit the top of the rep range on every set →
  add weight (5 lb upper, 10 lb lower, one plate on stacks, next loadable total for bars), else +1 rep per set.
  Two failed sessions in a row → −10% of the top set. More than six weeks away → −10%. Both land on the nearest
  weight that can be loaded, so a coarse plate set can't turn −10% into −30%.
- **Big jumps are earned.** With 10 lb as the smallest plate the next bar weight is 10 to 20 lb away, too much to
  take at the top of a 5–8 range. So the top of the range stretches, per weight, until the next weight at the
  bottom of the range is no harder than what you are already doing (by estimated one-rep max, Epley): bench
  stays at 135 until 4 × 11, then goes to 155 × 5; military press needs 4 × 16 at 65 before 85. The Summary shows
  the goal ("155 after 4 × 11"). A jump that would take more than eight extra reps (EZ bar 45 → 65, a 10 lb
  stack plate on a 10 lb lateral raise) is never planned: reps stop two past the range ("Topped out") until
  you load the next weight yourself in the player, and the plan follows what you logged. Machine stacks follow
  the same rule, which only matters where one plate is a large share of the weight.
- **Ratings** (see [Rating an exercise](#rating-an-exercise)) are stored per session and exercise in
  `exercise_ratings` and read as part of the exercise's history: `computeTarget` checks the last session's
  rating before anything it would work out from the numbers, except a layoff of more than six weeks.
- **Warm-ups** (barbell anchors) open at the weight you last warmed up with, scaled to today's working weight
  (e.g. 65 before a 115 top set), so the opener rises as you get stronger. With no logged warm-ups it is the empty
  bar. Then ~50 / 70 / 85% of the working weight, keeping only steps heavier than the set before.
  Bodyweight moves level up through variants (incline → floor → handles → decline push-ups).

## Backups

The server copies the whole database to `backups/` next to it (`/data/backups` in Docker,
`/var/www/workout/data/backups` on the homelab) at the two moments something can't be undone:

- before applying new migrations to an existing database (`workout-before-migration-<time>.db`), and
- before deleting a profile (`workout-before-deleting-<name>-<time>.db`).

To go back, stop the service and put the copy in place of `workout.db` (remove any `workout.db-wal` /
`workout.db-shm` next to it). Copies are never pruned; delete old ones by hand.

Migrations run with SQLite's foreign keys switched off and are checked afterwards (`PRAGMA foreign_key_check`),
because drizzle applies them inside one transaction, where a table rebuild with enforcement on would
cascade-delete the logged sets. The profiles migration (`drizzle/0002_profiles.sql`) only adds: the old
`settings` and `exercise_prefs` tables are left in place, unused, as a copy of what the single-user app stored.
`drizzle/0003_exercise_ratings.sql` creates one new table and touches nothing else.

## Development

```bash
npm test               # unit + integration (Vitest)
npm run coverage       # with coverage report
npm run e2e            # Playwright: whole sessions driven by remote keys at 1920×1080 and 960×540@2x,
                       # and by taps at a phone viewport (the `phone` project, tests/e2e/phone*.spec.ts)
npm run typecheck
npm run db:generate    # after changing src/server/db/schema.ts (review the SQL: see drizzle/0002_profiles.sql)
npm run fetch-media    # download/normalise frames for new library entries
npm run make-icons     # re-render the Home Screen icons in public/icons from the app mark
```

## Credits

- Exercise photos and base instructions: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense).
  The upstream doesn't document where the photos came from, so keep your instance private.
- Muscle maps: [body-highlighter](https://github.com/lahaxearnaud/body-highlighter) (MIT).
- Spatial navigation: [Norigin Spatial Navigation](https://github.com/NoriginMedia/Norigin-Spatial-Navigation) (MIT).
- Fonts: Barlow / Barlow Condensed (SIL OFL) via Fontsource.
