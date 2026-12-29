# Starwalk: progress and next steps

This file is the shared memory for whoever works on Starwalk, whichever assistant that is. Read it from top to bottom before changing anything. GitHub is the source of truth, so check this file against it.

## What it is
A native iPhone app (SwiftUI, iOS 26 and later) that draws walks as stars. The name is constellation plus walking. The owner's idea came from wanting to see the day's steps as a map of where they went; it is also their first try at a real iPhone app.

## Current state
- **Version**: `v0.1.0`, the first prototype. Not yet tried on an iPhone.
- **Repo**: `https://github.com/pranjalparashar1/starwalk`, public. **No real location may ever be in it**, nor in tests, pictures or pull requests: walks show where the owner lives. Use the made-up city, or the simulator in Paris.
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
1. **Owner:** install the app, open the example, then take a real walk with the phone locked in a pocket.
2. **Claude:** compare that walk with the street it was on, and tune `Track.swift` on it, without the walk entering this repo.
3. **Claude, once the owner says so:** a Live Activity with distance and time on the lock screen; recording all day; Apple's developer program and TestFlight, so that the app doesn't stop after 7 days.

## Open decisions
- **Remember the day, or discover new places?** Which one the app is mostly for. The prototype does both; the owner decides after using it.

## Working rules
- **Versions**: every change to the app gets the next version, chosen by whoever makes it; never ask the owner for a number. A fix or polish raises the last digit, something new to see or do raises the middle one. The first digit changes only when the owner asks. It is written in `project.yml` (`MARKETING_VERSION`), in "Current state" and at the start of the Changelog entry, as in (`v0.1.0`). `scripts/check.mjs` fails CI when they disagree.
- **One change, one pull request**, so that any one can be undone while the rest stay.
- **Merging**: the owner, 2026-12-22: "you have the authority to merge all PRs". CI must be green first.
- **Facts and guesses**: say what was tested and how, call a likely explanation likely, and say when something is unknown. Owner: "do not pass off as certain that which is an educated guess".
- **Removed features stay findable**: a pull request that removes one adds an entry to `docs/Removed.md`.
- **Anything that can be added can be removed**, every control does what it looks like, and there is always a way back (owner, 2026-12-29).
- **The file of a walk** (`WalkFile`) is a promise: old files must stay readable. Only add to it, or raise its number and read both.
- **No Mac here**: the core builds and tests on Linux (the toolchain in the `swift:6.2-noble` image), the app only on GitHub's Macs.

## Changelog
Newest first.

- **2026-12-29 (`v0.1.0`)**: **The first Starwalk.** Go for a walk with the phone locked, see it drawn as stars with an aurora when it ends, pull back to every walk on a dark city with lit streets, a calendar with each day's shape, backup, delete with Undo, and an example to play with. The owner first asked for a web app and changed that the same day: "Let's just go straight into the app."
