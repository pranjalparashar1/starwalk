import StarwalkCore
import SwiftUI

/// Behind seven taps on the version: what the recording is made of, and made-up walks with trouble in them
struct DeveloperSheet: View {
    @Bindable var model: AppModel

    var body: some View {
        NavigationStack {
            Form {
                Section("Made-up walks, in the example") {
                    Picker("Trouble", selection: $model.trouble) {
                        ForEach(MadeUpWalk.Trouble.allCases, id: \.self) { Text(name($0)).tag($0) }
                    }
                    if let measure = model.lastMeasure { Text(measure) }
                }
                Section {
                    Toggle("Show every GPS reading", isOn: $model.showsReadings)
                }
                if let day = model.day {
                    Section("GPS readings of this day") {
                        ForEach(day.walks) { walk in
                            let accuracy = walk.walk.fixes.map(\.accuracy).sorted()
                            LabeledContent("\(walk.walk.fixes.count) readings in \(walk.track.pieces.count) pieces",
                                           value: accuracy.isEmpty ? "" : "± \(Int(accuracy[accuracy.count / 2])) m")
                        }
                    }
                }
                Section {
                    LabeledContent("Version", value: "\(info("CFBundleShortVersionString")) (\(info("CFBundleVersion")))")
                }
            }
            .navigationTitle("Developer mode")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func info(_ key: String) -> String { Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "" }
    private func name(_ trouble: MadeUpWalk.Trouble) -> String {
        switch trouble {
        case .none: "None"
        case .tallBuildings: "Weak signal"
        case .jumps: "Sudden jumps"
        case .gap: "No signal for a while"
        case .ride: "A bus ride"
        case .standing: "Standing still"
        }
    }
}
