import StarwalkCore
import SwiftUI
import UniformTypeIdentifiers

struct RootView: View {
    @State private var model = AppModel()
    @State private var isCalendarOpen = false
    @State private var isSaving = false
    @State private var isRestoring = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase

    var body: some View {
        GeometryReader { space in
            let whole = CGSize(width: space.size.width + space.safeAreaInsets.leading + space.safeAreaInsets.trailing,
                               height: space.size.height + space.safeAreaInsets.top + space.safeAreaInsets.bottom)
            let frame = framing(whole, space.safeAreaInsets)
            ZStack {
                map(frame, whole).ignoresSafeArea()
                if let reveal = model.reveal, let day = frame.day {
                    RevealView(reveal: reveal, frame: day) { withAnimation(.easeOut(duration: 0.35)) { model.reveal = nil } }
                        .id(reveal.id)
                        .transition(.asymmetric(insertion: .identity, removal: .opacity))
                }
                VStack(spacing: 0) {
                    TopBar(model: model, isSaving: $isSaving, isRestoring: $isRestoring)
                    Spacer(minLength: 0)
                    BottomBar(model: model, isCalendarOpen: $isCalendarOpen)
                }
                .padding(.horizontal, 20)
                .opacity(model.reveal?.isNew == true ? 0 : 1)
                .animation(.easeInOut(duration: 0.5), value: model.reveal?.isNew)
            }
        }
        .background(.black)
        .task { await model.open() }
        .onChange(of: model.reveal) { if reduceMotion { model.reveal = nil } }
        .onChange(of: phase) {
            if phase == .active { model.redraw() } else if phase == .background { model.reveal = nil }
        }
        .sheet(isPresented: $isCalendarOpen) { CalendarSheet(model: model) }
        .fileExporter(isPresented: $isSaving, document: BackupFile(data: isSaving ? model.backup() : Data()), contentType: .json, defaultFilename: "Starwalk backup") { _ in }
        .fileImporter(isPresented: $isRestoring, allowedContentTypes: [.json]) { result in
            if case let .success(url) = result { model.restore(url) }
        }
        .modifier(Questions(model: model))
    }

    private func framing(_ size: CGSize, _ safe: EdgeInsets) -> (day: Framing?, shown: Framing?) {
        func fit(_ bounds: Bounds, side: Double) -> Framing {
            Framing(bounds, width: size.width, height: size.height, top: safe.top + 150, bottom: safe.bottom + 130, side: side)
        }
        var day: Framing?
        if let recording = model.recording {
            if let bounds = recording.shape.bounds { day = fit(bounds.atLeast(260), side: 56) } else if let fix = recording.walk.fixes.last {
                day = fit(Bounds([Coordinate(lat: fix.lat, lon: fix.lon)])!.atLeast(260), side: 56)
            }
        } else if let bounds = model.day?.shape.bounds { day = fit(bounds.atLeast(200), side: 44) }
        guard model.scope == .everything, let shape = model.shape, let wide = pulledBack(from: shape, over: model.walks) else { return (day, day) }
        return (day, fit(wide, side: 16))
    }

    private func map(_ frame: (day: Framing?, shown: Framing?), _ size: CGSize) -> some View {
        let walks = model.walks
        let isWalking = model.recording != nil
        return SkyMap(
            ground: model.isExample ? .madeUp : model.showsStreets ? .real : .none,
            exampleStreets: model.exampleStreets,
            shape: model.shape, isShapeHidden: model.reveal != nil, isWalking: isWalking,
            streets: walks.flatMap { model.lit[$0.id]?.streets ?? [] },
            // Until its streets are known, a walk is lit along its own line
            offStreet: walks.flatMap { walk in model.lit[walk.id]?.offStreet ?? walk.track.pieces.map { $0.map(\.place) } },
            readings: model.showsReadings ? (model.recording?.walk.fixes ?? model.day?.walks.flatMap(\.walk.fixes) ?? []).map { Coordinate(lat: $0.lat, lon: $0.lon) } : [],
            isPulledBack: model.scope == .everything,
            frame: frame.shown, dayZoom: frame.day?.zoom ?? 14, framing: model.framing,
            onPulledBack: { model.scope = .everything },
            onLetGo: { if model.reveal != nil { model.reveal = nil } },
            onTap: { model.tapMap(at: $0, reach: $1) })
    }
}

// MARK: Top

private struct TopBar: View {
    let model: AppModel
    @Binding var isSaving: Bool
    @Binding var isRestoring: Bool

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                if model.isLoading {
                    // The shape of what comes, for as long as reading the walks takes
                    RoundedRectangle(cornerRadius: 8).fill(Palette.tile).frame(width: 150, height: 34)
                    RoundedRectangle(cornerRadius: 6).fill(Palette.tile).frame(width: 110, height: 22)
                } else if model.recording != nil {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                        numbers(large: Say.meters(model.meters), small: [Say.time(model.seconds)])
                    }
                } else if model.scope == .everything {
                    numbers(large: "Every walk", small: [Say.meters(model.allMeters), model.walks.count == 1 ? "1 walk" : "\(model.walks.count) walks"])
                } else if let day = model.day {
                    numbers(large: title(day.date), small: [Say.meters(day.meters), Say.time(day.seconds)])
                }
            }
            .animation(.smooth(duration: 0.35), value: model.scope)
            .animation(.smooth(duration: 0.35), value: model.dayDate)
            Spacer()
            if model.recording == nil, !model.isLoading { menu }
        }
        .padding(.top, 12)
    }

    private func numbers(large: String, small: [String]) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(large).font(.largeTitle.bold()).monospacedDigit().foregroundStyle(Palette.ink)
            HStack(spacing: 14) { ForEach(small, id: \.self) { Text($0) } }
                .font(.title3).monospacedDigit().foregroundStyle(Palette.quiet)
        }
        .contentTransition(.numericText())
        .shadow(color: .black, radius: 6) // over lit streets
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("Title")
    }

    private func title(_ date: Date) -> String {
        if Calendar.current.isDateInToday(date) { return "Today" }
        if Calendar.current.isDateInYesterday(date) { return "Yesterday" }
        let isThisYear = Calendar.current.isDate(date, equalTo: .now, toGranularity: .year)
        return date.formatted(isThisYear ? .dateTime.day().month(.wide) : .dateTime.day().month(.abbreviated).year())
    }

    private var menu: some View {
        Menu {
            if model.isExample {
                Button("Close the example", systemImage: "xmark") { model.closeExample() }
            } else {
                @Bindable var model = model
                Toggle("Show streets", systemImage: "map", isOn: $model.showsStreets)
                if !model.walks.isEmpty { Button("Save a backup", systemImage: "square.and.arrow.up") { isSaving = true } }
                Button("Restore a backup", systemImage: "square.and.arrow.down") { isRestoring = true }
                Button("Open the example", systemImage: "play") { model.openExample() }
            }
            if !model.walks.isEmpty {
                Menu("Delete", systemImage: "trash") {
                    if model.scope == .day {
                        ForEach(model.day?.walks ?? []) { walk in
                            Button("Walk at \(Date(timeIntervalSince1970: walk.walk.start).formatted(date: .omitted, time: .shortened)), \(Say.meters(walk.track.length))", role: .destructive) { model.delete([walk]) }
                        }
                    }
                    Button("Every walk", role: .destructive) { model.question = .deleteAll }
                }
            }
        } label: {
            Image(systemName: "ellipsis").font(.title3.weight(.semibold)).frame(width: 44, height: 44)
        }
        .foregroundStyle(Palette.ink)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel("More")
        .accessibilityIdentifier("More")
    }
}

// MARK: Bottom

private struct BottomBar: View {
    let model: AppModel
    @Binding var isCalendarOpen: Bool
    @State private var isArmed = false
    @Namespace private var glass

    var body: some View {
        VStack(spacing: 14) {
            if let undo = model.undo {
                HStack(spacing: 14) {
                    Text(undo.text)
                    Button("Undo") { model.undoDelete() }.fontWeight(.semibold).foregroundStyle(Palette.walked)
                }
                .padding(.horizontal, 20).frame(height: 48)
                .glassEffect(.regular, in: .capsule)
                .transition(.opacity)
            } else if model.scope == .everything, model.showsStreets, !model.isExample {
                Link("OpenFreeMap © OpenMapTiles Data from OpenStreetMap", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
                    .font(.caption2).foregroundStyle(Palette.quiet)
                    .shadow(color: .black, radius: 4)
            }
            if model.walks.isEmpty, model.recording == nil, !model.isLoading {
                Button("See an example") { model.openExample() }
                    .foregroundStyle(Palette.quiet).frame(height: 44)
            }
            GlassEffectContainer(spacing: 12) {
                HStack(spacing: 12) {
                    if model.recording == nil, !model.walks.isEmpty {
                        round("calendar", "Calendar") { isCalendarOpen = true }.glassEffectID("calendar", in: glass)
                    }
                    main.glassEffectID("main", in: glass)
                    if !model.walks.isEmpty, model.shape?.bounds != nil {
                        round(model.scope == .day ? "map" : "point.topleft.down.to.point.bottomright.curvepath",
                              model.scope == .day ? "Every walk" : "Back to the walk") {
                            withAnimation(.smooth) { model.toggleScope() }
                        }
                        .glassEffectID("scope", in: glass)
                    }
                }
            }
        }
        .animation(.smooth(duration: 0.4), value: model.recording == nil)
        .animation(.smooth(duration: 0.3), value: model.undo)
        .padding(.bottom, 12)
        .sensoryFeedback(.impact(weight: .medium), trigger: model.recording == nil)
        .sensoryFeedback(.selection, trigger: isArmed) { _, now in now }
        .sensoryFeedback(.selection, trigger: model.scope)
    }

    private var main: some View {
        Button {
            if model.recording == nil { model.startWalk() } else if isArmed { isArmed = false; model.endWalk() } else {
                isArmed = true
                Task { try? await Task.sleep(for: .seconds(4)); isArmed = false }
            }
        } label: {
            Text(model.recording == nil ? "Go for a walk" : isArmed ? "Tap again to end" : "End walk")
                .font(.headline)
                .foregroundStyle(isFilled ? .black : Palette.ink)
                .frame(maxWidth: .infinity).frame(height: 56)
                .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .glassEffect(isFilled ? .regular.tint(Palette.walked).interactive() : .regular.interactive(), in: .capsule)
        .animation(.smooth(duration: 0.25), value: isArmed)
        .disabled(model.isLoading)
        .accessibilityIdentifier("Main")
    }
    private var isFilled: Bool { model.recording == nil || isArmed }

    private func round(_ symbol: String, _ name: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            Image(systemName: symbol).font(.title3.weight(.medium)).frame(width: 56, height: 56).contentShape(.circle)
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(.plain)
        .foregroundStyle(Palette.ink)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(name)
        .accessibilityIdentifier(name)
    }
}

// MARK: Questions

private struct Questions: ViewModifier {
    @Bindable var model: AppModel

    func body(content: Content) -> some View {
        content.alert(title, isPresented: Binding(get: { model.question != nil }, set: { if !$0 { model.question = nil } }), presenting: model.question) { question in
            switch question {
            case .refused:
                Button("Open Settings") { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }
                Button("Not now", role: .cancel) {}
            case let .unfinished(walk):
                Button("Keep walking") { model.resume(walk) }
                Button("End it at \(time(walk.lastSeen))") { model.close(walk) }
            case .deleteAll:
                Button("Delete \(model.walks.count) walks", role: .destructive) { model.delete(model.walks) }
                Button("Cancel", role: .cancel) {}
            default: Button("OK", role: .cancel) {}
            }
        } message: { question in
            switch question {
            case .refused: Text("Set Location to While Using the App, with Precise Location on.")
            case let .unfinished(walk): Text("Starwalk closed at \(time(walk.lastSeen)), before you ended the walk.")
            case .tooShort: Text("It was under 20 meters, so it wasn't kept.")
            case .cannotSave: Text("Free some storage on this iPhone. Until then, new parts of a walk can be lost.")
            case .badBackup(.newer): Text("A newer version of Starwalk made this file. Update Starwalk, then restore it.")
            case .badBackup: Text("This file isn't a Starwalk backup. Your walks haven't changed.")
            case .deleteAll: Text("Save a backup first if you may want them later. You can undo this for 8 seconds.")
            }
        }
    }

    private var title: String {
        switch model.question {
        case .refused: "Starwalk needs your location to draw a walk"
        case .unfinished: "Are you still on your walk?"
        case .tooShort: "That walk was too short to draw"
        case .cannotSave: "Starwalk can't save"
        case .badBackup: "Nothing was restored"
        case .deleteAll: "Delete every walk?"
        case nil: ""
        }
    }
    private func time(_ seconds: Double) -> String { Date(timeIntervalSince1970: seconds).formatted(date: .omitted, time: .shortened) }
}

struct BackupFile: FileDocument {
    static let readableContentTypes = [UTType.json]
    var data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}
