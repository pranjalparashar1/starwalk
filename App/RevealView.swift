import StarwalkCore
import SwiftUI
import UIKit

/// A walk drawing itself, star by star, over the map. When it's through, or at a touch, the map shows the same
/// stars in the same places and this goes away. After a walk that has just ended an aurora rises behind it.
struct RevealView: View {
    let reveal: AppModel.Reveal
    let frame: Framing
    let onEnd: () -> Void
    @State private var began = Date.now

    private var wait: Double { reveal.isNew ? 1.0 : 0.25 }
    private var length: Double { reveal.isNew ? 3.0 : 1.3 }
    private var after: Double { reveal.isNew ? 2.2 : 0.5 }

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSince(began)
            GeometryReader { space in
                ZStack {
                    if reveal.isNew {
                        let light = ramp(t, 0, 1.6) * (1 - ramp(t, wait + length + 0.6, 1.5))
                        Color.black
                        Rectangle().colorEffect(ShaderLibrary.aurora(.float2(space.size), .float(t + 4), .float(light * 0.8)))
                    }
                    Canvas { context, size in draw(context, size, t) }
                }
            }
        }
        .ignoresSafeArea()
        .contentShape(.rect)
        .onTapGesture(perform: onEnd)
        .accessibilityHidden(true)
        .task(id: reveal.id) { await play() }
    }

    /// The phone ticks as each star lights, and more firmly for the last
    private func play() async {
        began = .now
        let soft = UIImpactFeedbackGenerator(style: .soft), firm = UIImpactFeedbackGenerator(style: .rigid)
        soft.prepare()
        for star in reveal.shape.stars.sorted(by: { $0.at < $1.at }) {
            let left = moment(star.at) - Date.now.timeIntervalSince(began)
            if left > 0 { try? await Task.sleep(for: .seconds(left)) }
            if Task.isCancelled { return }
            if star.isLast { firm.impactOccurred() } else if reveal.isNew { soft.impactOccurred(intensity: 0.35 + 0.5 * star.size) }
        }
        try? await Task.sleep(for: .seconds(after))
        if !Task.isCancelled { onEnd() }
    }

    /// When the drawing gets as far as `share` of the walk: slow at both ends
    private func moment(_ share: Double) -> Double { wait + length * acos(1 - 2 * min(1, max(0, share))) / .pi }
    private func ramp(_ t: Double, _ from: Double, _ length: Double) -> Double {
        let k = max(0, min(1, (t - from) / length))
        return k * k * (3 - 2 * k)
    }

    private func draw(_ context: GraphicsContext, _ size: CGSize, _ t: Double) {
        func point(_ c: Coordinate) -> CGPoint {
            let p = frame.point(c, width: size.width, height: size.height)
            return CGPoint(x: p.x, y: p.y)
        }
        let drawn = t <= wait ? 0 : t >= wait + length ? 1 : (1 - cos(.pi * (t - wait) / length)) / 2
        for line in reveal.shape.lines where line.from < drawn {
            var path = Path()
            path.addLines(line.places.map(point))
            let part = line.to > line.from ? min(1, (drawn - line.from) / (line.to - line.from)) : 1
            context.stroke(path.trimmedPath(from: 0, to: part), with: .color(Palette.walked.opacity(0.8)),
                           style: StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round))
        }
        for star in reveal.shape.stars {
            let since = t - moment(star.at)
            guard since > 0, drawn > 0 else { continue }
            let p = point(star.place)
            // Past its size, then back to it
            let grown = 1 - exp(-9 * since) * cos(13 * since)
            if star.isLast {
                let r = 16 * grown + 14 * exp(-3.2 * since) * min(1, since * 8)
                let box = CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)
                context.fill(FourPoints().path(in: box), with: .color(Palette.walked))
                let ring = 14 + 70 * (1 - exp(-2.6 * since)), seen = max(0, 1 - since / 1.1)
                context.stroke(Path(ellipseIn: CGRect(x: p.x - ring, y: p.y - ring, width: 2 * ring, height: 2 * ring)),
                               with: .color(Palette.walked.opacity(0.7 * seen)), lineWidth: 1.5)
            } else {
                let r = (2.2 + 2.4 * star.size) * grown * (1 + 0.8 * exp(-5 * since))
                context.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)), with: .color(Palette.walked))
            }
        }
    }
}
