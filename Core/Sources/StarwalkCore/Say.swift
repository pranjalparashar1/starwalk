import Foundation

/// The numbers a walk is told in
public enum Say {
    public static func meters(_ meters: Double, locale: Locale = .current) -> String {
        func number(_ value: Double, _ places: Int) -> String {
            value.formatted(.number.precision(.fractionLength(places)).locale(locale))
        }
        if meters < 995 { return "\(number((meters / 10).rounded() * 10, 0)) m" }
        return "\(number(meters / 1000, meters < 99_950 ? 1 : 0)) km"
    }
    public static func time(_ seconds: Double) -> String {
        let minutes = Int((max(0, seconds) / 60).rounded(.down))
        return minutes < 60 ? "\(minutes) min" : "\(minutes / 60) h \(minutes % 60) min"
    }
}
