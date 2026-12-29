import StarwalkCore
import SwiftUI

/// Every day with the shape that was walked on it, month under month
struct CalendarSheet: View {
    let model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var taps = 0
    @State private var isDeveloperOpen = false

    var body: some View {
        let calendar = Calendar.current
        let shapes = Dictionary(uniqueKeysWithValues: model.days.map { ($0.date, $0.shape) })
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 32) {
                ForEach(months(calendar), id: \.self) { month in
                    VStack(alignment: .leading, spacing: 12) {
                        Text(month.formatted(.dateTime.month(.wide).year())).font(.title2.bold())
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 7), spacing: 6) {
                            ForEach(Array(cells(month, calendar).enumerated()), id: \.offset) { _, date in
                                if let date { tile(date, shapes[date], calendar) } else { Color.clear.aspectRatio(0.8, contentMode: .fit) }
                            }
                        }
                    }
                }
                Text("Starwalk \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                    .font(.footnote).foregroundStyle(Palette.faint)
                    .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                    .onTapGesture { taps += 1; if taps >= 7 { taps = 0; isDeveloperOpen = true } }
                    .accessibilityIdentifier("Version")
            }
            .padding(.horizontal, 16).padding(.top, 28)
        }
        .defaultScrollAnchor(.bottom)
        .scrollIndicators(.hidden)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .sheet(isPresented: $isDeveloperOpen) { DeveloperSheet(model: model) }
    }

    private func tile(_ date: Date, _ shape: Constellation?, _ calendar: Calendar) -> some View {
        let number = calendar.component(.day, from: date)
        return Button {
            dismiss()
            model.show(date)
        } label: {
            VStack(spacing: 0) {
                Text("\(number)").font(.caption2).monospacedDigit()
                    .foregroundStyle(calendar.isDateInToday(date) ? Palette.walked : shape == nil ? Palette.faint : Palette.quiet)
                    .padding(.top, 5)
                SmallShape(shape: shape).padding(7)
            }
            .frame(maxWidth: .infinity)
            .aspectRatio(0.8, contentMode: .fit)
            .background(shape == nil ? Color.clear : Palette.tile, in: .rect(cornerRadius: 10))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(shape == nil)
        .accessibilityLabel(date.formatted(date: .long, time: .omitted))
        .accessibilityIdentifier(shape == nil ? "Empty day" : "Day with a walk")
    }

    private func months(_ calendar: Calendar) -> [Date] {
        func first(_ date: Date) -> Date { calendar.dateInterval(of: .month, for: date)!.start }
        var month = first(model.days.last?.date ?? .now), out: [Date] = []
        let last = first(max(.now, model.days.first?.date ?? .now))
        while month <= last, out.count < 1200 {
            out.append(month)
            month = calendar.date(byAdding: .month, value: 1, to: month)!
        }
        return out
    }

    private func cells(_ month: Date, _ calendar: Calendar) -> [Date?] {
        let before = (calendar.component(.weekday, from: month) - calendar.firstWeekday + 7) % 7
        let days = calendar.range(of: .day, in: .month, for: month)!
        return Array(repeating: nil, count: before) + days.map { calendar.date(byAdding: .day, value: $0 - 1, to: month) }
    }
}

private struct SmallShape: View {
    let shape: Constellation?
    var body: some View {
        Canvas { context, size in
            guard let shape, let bounds = shape.bounds else { return }
            let frame = Framing(bounds.atLeast(150), width: size.width, height: size.height, top: 1, bottom: 1, side: 1)
            // The map stops zooming in at some point; a small tile must not
            func point(_ c: Coordinate) -> CGPoint { let p = frame.point(c, width: size.width, height: size.height); return CGPoint(x: p.x, y: p.y) }
            for line in shape.lines {
                var path = Path()
                path.addLines(line.places.map(point))
                context.stroke(path, with: .color(Palette.walked), style: StrokeStyle(lineWidth: 1.2, lineCap: .round, lineJoin: .round))
            }
            if let last = shape.stars.last {
                let p = point(last.place)
                context.fill(FourPoints().path(in: CGRect(x: p.x - 4, y: p.y - 4, width: 8, height: 8)), with: .color(Palette.walked))
            }
        }
    }
}
