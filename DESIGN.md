# Starwalk: how it looks, moves and speaks

Taken from the code. Where this file and the code disagree, the code wins. Update this file in the same pull request as any change to the look.

## The idea
You walk, and the ground becomes a sky. A day's walk is a line of stars. Pull back, and it joins every other walk on a dark city, where the streets you walked stay lit. It is one map all the way: nothing opens or closes between the two.

## Colors
All from Sanzo Wada's combination **#208**, on black. No others without the owner's yes.

| Role | Color | Means |
| --- | --- | --- |
| Walked | Sulphur Yellow `#f5ecc2` | Everything you walked, and the one filled button |
| Ground | Antwarp Blue `#007190` | Streets and water that are simply there, always dim |
| Aurora | both, and Green Blue `#099197` | Only in the aurora, and the raw GPS readings in developer mode |
| Ink | white, at 100, 62 and 32% | Words |

Bright means walked, dark means not yet. On overlap a lit street gets brighter, so the ones walked often stand out.

## Native first
SwiftUI's own Liquid Glass for every control (`glassEffect`, `GlassEffectContainer`), the system's menu, sheet, alerts, file picker and font (SF Pro). Never an imitation of any of them. One filled button on a screen.

## Motion
| Moment | How |
| --- | --- |
| Day to city and back | The camera, 1.1 s, `(0.32, 0.72, 0, 1)`. The streets fade by zoom, worked out by the map on every frame, so a pinch does the same as the button |
| A day opens | The walk draws itself in 1.3 s, each star growing past its size and back |
| A walk ends | The same in 3 s, with the aurora behind it: a ribbon with a silk surface (`Aurora.metal`). The numbers come after it. A touch skips it |
| Reduce Motion | No drawing, no aurora, the camera jumps |

The aurora is for this one moment. Don't put it behind the map, numbers or any resting screen.

Haptics: a soft tick for each star that lights after a walk, a firm one for the last, one at the start and end of a walk, a light one for the rest.

## Words
Short, plain and complete. Buttons name what they do. No explaining lines on a screen: it's an app, not a report. A screen shows a fact once. Follow the owner's skills `deslop-ui` and `better-microcopy`.

## Icon
`design/icon.svg`: three small stars joined to a large one. Two colors, no gradient. Export it to `App/Assets.xcassets/AppIcon.appiconset/icon.png` at 1024 px.
