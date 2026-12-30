# Starwalk: progress and next steps

This file is the shared memory for whoever works on Starwalk, whichever assistant that is. Read it from top to bottom before changing anything. GitHub is the source of truth, so check this file against it.

## What it is
An app that draws walks as stars, in two forms: a web app for the Home Screen (`web/`), which the owner tries first, and a native iPhone app (SwiftUI, iOS 26 and later), which waits until they can install it. The name is constellation plus walking. The owner's idea came from wanting to see the day's steps as a map of where they went; it is also their first try at a real iPhone app.

## Current state
- **Web app**: `v0.3.0`, at https://pranjalparashar1.github.io/starwalk/. Not yet tried on an iPhone.
- **iPhone app**: `v0.1.0`, the first prototype. Not yet tried on an iPhone. Its map came out black in the simulator at first; since commit `1fa7144` the simulator's pictures show the example city and the real streets of Paris. It doesn't have the owner's looks of 2026-12-29 yet (see below).
- **Repo**: `https://github.com/pranjalparashar1/starwalk`, public. **No real location may ever be in it**, nor in tests, pictures or pull requests: walks show where the owner lives. Use the made-up city, or the simulator in Paris.
- **The owner's choices** (2026-12-29, from the mockup page): dots with one four-pointed star at the end; walks light the streets near them, and the rest stays black; a ring of grain leaves the last star when a walk ends; it opens on the last day, with a button that shows or hides the city.

### The web app (`web/`, plain modules, nothing to build)
- **What it can't do**: follow a walk while the phone is locked or another app is in front. iOS gives web pages no location then (understood, not tested here). So it keeps the screen on, and what is missed stays a gap.
- **`core.js`** is the iPhone app's `StarwalkCore` carried over: the line, the stars, reading street tiles, lit streets, the walk's file. `tests/core.test.mjs` compares the two on `tests/native.json`, made by the Swift core. **Change them together.**
- **`recorder.js`**: positions, the screen kept on (Wake Lock), asking again when positions stop without a word or the app comes back. It notes each of these as an event. **`store.js`**: every reading is written to IndexedDB (`starwalk`) the moment it arrives. A walk goes on by itself when the app is opened within 10 minutes of its last reading, and asks otherwise.
- **`streets.js`**: OpenFreeMap's squares, only asked for while the city is shown, kept in the cache `starwalk-streets`. Drawn by us on a canvas (`sky.js`), no map library.
- **`route.js`**: "Fill in the gap", offered after a walk with one and in the menu. The shortest way along the streets, worked out on the phone, dotted, not counted in the distance but named beside it ("400 m filled in"), kept apart from the readings (a `fill` line in the walk's file) and possible to take out. Straight when no street joins the ends. A ride is not a gap.
- **`report.js`**, "How it went" in the menu: accuracy, gaps, time off the screen, and a report to share, with meters from the first reading in place of any location.
- **Same address as Scale and StandBy**: every storage and cache name starts with `starwalk`.
- **Tests**: `npm run check` before every pull request, about 25 seconds: versions, `web/tests/*.test.mjs`, and `web/tests/walk.cjs`, which goes through every screen in five parts at once, each on a phone of its own (needs Playwright; pictures in `.tmp/walk/`). While working on one thing run only its part: `npm run walk -- only=gap` (or `walk`, `keeping`, `trouble`, `example`). CI runs it on pull requests and on `main`, not on a branch without one, in Safari's engine too, once on the real map over Paris, and puts the pictures in `web-screens.zip` on the test-build release.
- **Going online**: a push to `main` that passes everything (`.github/workflows/web.yml`). GitHub then tries the live app itself (`npm run live`): a red "live" means revert or fix at once. Installed copies take the new version the next time they are opened, never during a walk.

### The iPhone app
- **Getting it on the phone**: every push builds `Starwalk.ipa`, not signed, and puts it on the [test-build release](https://github.com/pranjalparashar1/starwalk/releases/tag/test-build). The owner has Windows and no Mac: Sideloadly signs it with their own Apple account and installs it over a cable. With a free account it runs for 7 days. No password, certificate or key ever goes in this repo.
- **Recording** (`App/LocationSource.swift`, `App/AppModel.swift`): "Go for a walk" starts the iPhone's own location, best accuracy, which goes on with the phone locked (background mode `location`, and only "While Using" permission). Every raw reading is written to the walk's own file the moment it arrives, so a walk survives the app being ended at any point. On the next opening it goes on by itself if the last reading is under 10 minutes old, and asks otherwise. All-day recording is a later step.
- **The line** (`Core/Sources/StarwalkCore/Track.swift`): worked out from the raw readings each time, never stored. A Kalman filter run forwards and back, that doesn't believe jumps, turns standing still into one place, leaves out rides (over 25 km/h) and ends a piece where nothing was recorded. A gap stays a gap; nothing is drawn or counted across it.
- **The map** (`App/SkyMap.swift`): MapLibre Native, with a style of our own. Streets and water from OpenFreeMap (OpenStreetMap's data), whose terms allow apps, need no key and allow keeping map squares offline. Its server sees which squares are looked at, with the phone's internet address; its privacy page says it logs neither address nor which square. "Show streets" in the menu turns it off, and the app works without it.
- **Lit streets** (`App/StreetLighter.swift`, `Core/.../LitStreets.swift`): for each walk the squares it touched are read once, and the streets it ran along are kept on the phone. Off a street, the walk's own line is lit.
- **The example**: a made-up city in the Atlantic with weeks of walks, in memory only. "Go for a walk" there plays a made-up walk at 25 times the speed. It is how to see everything without going out. Real walks are never touched.
- **Developer mode**: seven taps on the version under the calendar. Trouble for the made-up walks (weak signal, jumps, no signal, a bus ride, standing still), how many meters off the drawn line was, and every raw reading as a dot.
- **Tests**: `swift test --package-path Core` for everything without a screen, and `UITests`, which walk through the app in the simulator and keep a picture of each screen (`screens.zip` on the test-build release).

### Measured
On made-up walks of 2.5 km, six of each kind, where the true path is known. The errors were made to drift the way GPS does, but they are made up: only a real walk on a known street shows what the iPhone does.

| Walk | Half of the line within | 95% within | Length against the true one |
| --- | --- | --- | --- |
| Clear sky (6 m accuracy) | 2.6 m | 8.8 m | 100% |
| Weak signal (24 m) | 9.0 m | 33 m | 107% |
| Sudden jumps | 2.6 m | 8.8 m | 100% |
| Nothing recorded for a fifth of it | 2.5 m | 8.9 m | 100% |
| A bus ride in it | 2.5 m | 9.0 m | 105% |
| Standing still for 7 minutes | 2.6 m | 8.8 m | 100% |

## Next steps
1. **Owner:** add the web app to the Home Screen, take a real walk with the screen on, and share the report from "How it went".
2. **Claude:** tune the line on that walk (`web/core.js` and `Track.swift` together), without the walk entering this repo.
3. **Owner:** see how a filled gap looks after a walk that has one. Their words: "Leave it as a gap, but the user has a choice. They can just say like fill in the gaps for now, and then we'll see how that looks."
4. **Claude:** bring the owner's looks to the iPhone app, see its map in the simulator, then hand it over.
5. **Claude, once the owner says so:** a Live Activity with distance and time on the lock screen; recording all day; Apple's developer program and TestFlight, so that the app doesn't stop after 7 days.

## Open decisions
None.

## Working rules
- **Versions**: every change to the app gets the next version, chosen by whoever makes it; never ask the owner for a number. A fix or polish raises the last digit, something new to see or do raises the middle one. The first digit changes only when the owner asks. The web app (`VERSION` in `web/app.js`) and the iPhone app (`MARKETING_VERSION` in `project.yml`) each have their own number, also written in "Current state" and at the start of the Changelog entry, as in (`web v0.2.0`) or (`app v0.1.0`). `scripts/check.mjs` fails CI when they disagree.
- **One change, one pull request**, so that any one can be undone while the rest stay.
- **Merging**: the owner, 2026-12-22: "you have the authority to merge all PRs". CI must be green first.
- **Facts and guesses**: say what was tested and how, call a likely explanation likely, and say when something is unknown. Owner: "do not pass off as certain that which is an educated guess".
- **Removed features stay findable**: a pull request that removes one adds an entry to `docs/Removed.md`.
- **Anything that can be added can be removed**, every control does what it looks like, and there is always a way back (owner, 2026-12-29).
- **The file of a walk** (`WalkFile`) is a promise: old files must stay readable. Only add to it, or raise its number and read both.
- **No Mac here**: the core builds and tests on Linux (the toolchain in the `swift:6.2-noble` image), the app only on GitHub's Macs.

## Changelog
Newest first.

- **2026-12-30**: **The live web app is tried out after every deploy.** GitHub waits for the new version, asks for every file, and records a made-up walk on the live address (`scripts/live.mjs`).
- **2026-12-30**: **The walk through the web app takes 24 seconds, not 85.** `web/tests/walk.cjs` goes in five parts at once. Nothing is left out: the same 16 steps and pictures. A branch with a pull request is no longer checked twice, and Chrome is no longer downloaded in CI. `npm run check` is new. Found on the way, in the test only: it handed the app 500 readings at once and closed it before all were written. It now waits for them; a phone gives about one a second.
- **2026-12-29 (`web v0.3.0`)**: **A gap can be filled in**, when the owner asks for it: dots along the streets between the two ends, which can be taken out again. Until then it stays a gap.
- **2026-12-29 (`web v0.2.0`)**: **Starwalk as a Home Screen web app**, for the owner's first real walk while installing the iPhone app waits. The owner: "just deploy it as a progressive web app first". With the looks they chose from the mockups, a button for the city, and a report on how each walk was recorded.
- **2026-12-29 (`app v0.1.0`)**: **The first Starwalk.** Go for a walk with the phone locked, see it drawn as stars with an aurora when it ends, pull back to every walk on a dark city with lit streets, a calendar with each day's shape, backup, delete with Undo, and an example to play with. The owner first asked for a web app and changed that the same day: "Let's just go straight into the app."
