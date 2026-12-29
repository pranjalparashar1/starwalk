# Learnings

What caused each bug, and the rule it left. Numbered, so that a commit or a test can name one.

1. **GPS is wrong the same way for many readings in a row.** Averaging a few seconds doesn't help, because the error drifts slowly. The filter in `Track.swift` therefore trusts each reading less than the accuracy it reports, and looks backwards as well as forwards.
2. **Keep the raw readings, draw from them.** `Track` is worked out new each time the app opens, so a better filter improves old walks too.
3. **MapLibre reads a style given as JSON while the map view is being made,** before its delegate is set, so `didFinishLoading style` is never heard and the map stays black. `makeUIView` therefore asks for `map.style` itself. (Found in the first simulator pictures.)
