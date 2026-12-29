import Observation
import StarwalkCore
import SwiftUI
import UIKit

@MainActor @Observable
final class AppModel {
    enum Scope { case day, everything }
    enum Question: Identifiable {
        case refused, unfinished(Walk), tooShort, cannotSave, badBackup(Backup.Trouble?), deleteAll
        var id: String { "\(self)" }
    }
    struct Recording {
        var walk: Walk
        var track = Track([])
        var shape = Constellation([])
        var isResumed = false
        /// For a made-up walk, so that what is drawn can be compared with it
        var madeUp: MadeUpWalk?
    }
    struct Reveal: Equatable {
        let id = UUID()
        var shape: Constellation
        var isNew: Bool // a walk that has just ended: slower, and with the aurora
    }
    struct Undo: Equatable {
        let id = UUID()
        var text: String
        var walks: [Walk]
    }

    // What there is
    private(set) var walks: [DrawnWalk] = []
    private(set) var days: [Day] = []
    private(set) var lit: [String: LitStreets] = [:]
    private(set) var isLoading = true
    private(set) var isExample = false
    private(set) var exampleStreets: [(places: [Coordinate], isWide: Bool)] = []

    // What is shown
    private(set) var dayDate: Date?
    var scope = Scope.day
    private(set) var recording: Recording?
    var reveal: Reveal?
    var question: Question?
    private(set) var undo: Undo?
    /// Goes up when the map should go back to what is shown, also when that hasn't changed
    private(set) var framing = 0
    var showsStreets = UserDefaults.standard.object(forKey: "showsStreets") as? Bool ?? true {
        didSet {
            UserDefaults.standard.set(showsStreets, forKey: "showsStreets")
            if showsStreets { lightStreets() }
        }
    }

    // Developer mode
    var trouble = MadeUpWalk.Trouble.none
    var showsReadings = false
    private(set) var lastMeasure: String?

    @ObservationIgnored private var store = WalkStore(isKept: true)
    @ObservationIgnored private var source: LocationSource?
    @ObservationIgnored private let lighter = StreetLighter()
    @ObservationIgnored private var lighting: Task<Void, Never>?
    @ObservationIgnored private var lastDrawn = 0.0
    @ObservationIgnored private var seed = UInt64(41)
    @ObservationIgnored private let city = MadeUpCity()

    var day: Day? { days.first { $0.date == dayDate } }
    var shape: Constellation? { recording?.shape ?? day?.shape }
    var seconds: Double {
        guard let recording else { return day?.seconds ?? 0 }
        return max(0, (source?.now ?? recording.walk.lastSeen) - recording.walk.start)
    }
    var meters: Double { recording?.track.length ?? day?.meters ?? 0 }
    var allMeters: Double { walks.reduce(0) { $0 + $1.track.length } }

    // MARK: Opening

    func open() async {
        guard isLoading, !isExample else { return }
        if ProcessInfo.processInfo.arguments.contains("-example") { openExample(); return }
        let store = store
        let loaded = await Task.detached(priority: .userInitiated) { () -> ([DrawnWalk], [Walk]) in
            let all = store.load()
            return (all.filter { $0.end != nil }.map(DrawnWalk.init), all.filter { $0.end == nil })
        }.value
        guard !isExample else { return }
        set(loaded.0)
        isLoading = false
        showLatest()
        lightStreets()
        // The app went away in the middle of a walk
        let unfinished = loaded.1.sorted { $0.start > $1.start }
        for walk in unfinished.dropFirst() { close(walk) }
        if let walk = unfinished.first {
            if walk.fixes.isEmpty { store.delete(walk.id) } else if Date().timeIntervalSince1970 - walk.lastSeen < 600 { resume(walk) } else { question = .unfinished(walk) }
        }
    }

    func openExample() {
        guard recording == nil else { return }
        isExample = true
        store = WalkStore(isKept: false)
        lighting?.cancel()
        reveal = nil
        undo = nil
        scope = .day
        lit = [:]
        exampleStreets = city.streets
        let made = MadeUpWalk.example(city: city, now: Date().timeIntervalSince1970).map(DrawnWalk.init)
        set(made)
        isLoading = false
        showLatest()
        lightStreets()
    }

    func closeExample() {
        if recording != nil { source?.stop(); recording = nil }
        isExample = false
        store = WalkStore(isKept: true)
        lighting?.cancel()
        reveal = nil
        undo = nil
        scope = .day
        lit = [:]
        exampleStreets = []
        set([])
        dayDate = nil
        isLoading = true
        Task { await open() }
    }

    private func set(_ walks: [DrawnWalk]) {
        self.walks = walks.sorted { $0.walk.start < $1.walk.start }
        days = Day.all(self.walks, calendar: .current)
        if day == nil { dayDate = days.first?.date }
    }

    private func showLatest() {
        dayDate = days.first?.date
        framing += 1
        if let day { reveal = Reveal(shape: day.shape, isNew: false) }
    }

    // MARK: Looking around

    func show(_ date: Date) {
        guard days.contains(where: { $0.date == date }) else { return }
        dayDate = date
        scope = .day
        framing += 1
        if let day { reveal = Reveal(shape: day.shape, isNew: false) }
    }

    func toggleScope() {
        reveal = nil
        scope = scope == .day ? .everything : .day
        framing += 1
    }

    func goBackToFrame() { framing += 1 }

    func tapMap(at place: Coordinate, reach: Double) {
        guard scope == .everything, recording == nil, let found = walk(at: place, within: reach, of: walks),
              let day = days.first(where: { $0.walks.contains { $0.id == found.id } }) else { return }
        show(day.date)
    }

    // MARK: Walking

    func startWalk() {
        guard recording == nil, !isLoading else { return }
        reveal = nil
        undo = nil
        scope = .day
        let source: LocationSource
        var madeUp: MadeUpWalk?
        if isExample {
            seed += 1
            let made = MadeUpLocation(city: city, trouble: trouble, seed: seed)
            madeUp = made.walk
            source = made
        } else {
            source = PhoneLocation()
        }
        record(Recording(walk: Walk(id: UUID().uuidString, start: source.now), madeUp: madeUp), from: source)
    }

    func resume(_ walk: Walk) {
        var walk = walk
        walk.end = nil
        let track = Track(walk.fixes)
        record(Recording(walk: walk, track: track, shape: Constellation([track]), isResumed: true), from: PhoneLocation())
    }

    private func record(_ new: Recording, from source: LocationSource) {
        do { try store.begin(new.walk) } catch { question = .cannotSave; return }
        recording = new
        self.source = source
        lastDrawn = 0
        framing += 1
        source.onFix = { [weak self] fix in self?.take(fix) }
        source.onRefused = { [weak self] in self?.refused() }
        source.start()
    }

    private func take(_ fix: Fix) {
        guard recording != nil else { return }
        recording?.walk.fixes.append(fix)
        do { try store.add(fix) } catch { if question == nil { question = .cannotSave } }
        // Nobody sees the line while the phone is locked, so it waits
        guard UIApplication.shared.applicationState != .background, fix.time - lastDrawn >= (isExample ? 12 : 1) else { return }
        lastDrawn = fix.time
        redraw()
    }

    func redraw() {
        guard let fixes = recording?.walk.fixes else { return }
        let track = Track(fixes)
        recording?.track = track
        recording?.shape = Constellation([track])
    }

    private func refused() {
        guard let walk = recording?.walk else { return }
        source = nil
        recording = nil
        if walk.fixes.isEmpty { store.delete(walk.id) } else { close(walk) }
        framing += 1
        question = .refused
    }

    func endWalk() {
        guard var recording, let source else { return }
        let end = source.now
        source.stop()
        self.source = nil
        recording.walk.end = end
        do { try store.finish(at: end) } catch { question = .cannotSave }
        self.recording = nil
        scope = .day
        let drawn = DrawnWalk(recording.walk)
        guard drawn.track.length >= 20 else {
            store.delete(drawn.id)
            question = .tooShort
            framing += 1
            return
        }
        if let made = recording.madeUp { lastMeasure = measure(drawn.track, made) }
        add(drawn)
        if let day { reveal = Reveal(shape: day.shape, isNew: true) }
        lightStreets()
    }

    /// Ends a walk the app wasn't there to end, at its last reading
    func close(_ walk: Walk) {
        var walk = walk
        walk.end = walk.lastSeen
        let drawn = DrawnWalk(walk)
        guard drawn.track.length >= 20 else { store.delete(walk.id); return }
        do { try store.write(walk) } catch { question = .cannotSave }
        add(drawn)
        lightStreets()
    }

    private func add(_ drawn: DrawnWalk) {
        set(walks.filter { $0.id != drawn.id } + [drawn])
        dayDate = days.first { $0.walks.contains { $0.id == drawn.id } }?.date
        framing += 1
    }

    private func measure(_ track: Track, _ made: MadeUpWalk) -> String {
        let off = made.metersOff(track)
        guard !off.isEmpty else { return "" }
        return String(format: "Half of the line within %.1f m, 95%% within %.1f m", off[off.count / 2], off[off.count * 95 / 100])
    }

    // MARK: Streets

    func lightStreets() {
        lighting?.cancel()
        if isExample {
            let (walks, streets) = (walks.filter { lit[$0.id] == nil }, exampleStreets.map(\.places))
            lighting = Task { [weak self] in
                let found = await Task.detached { walks.map { ($0.id, LitStreets(track: $0.track, streets: streets)) } }.value
                guard !Task.isCancelled else { return }
                self?.lit.merge(found) { $1 }
            }
            return
        }
        guard showsStreets else { return }
        let missing = walks.reversed().filter { lit[$0.id] == nil }
        lighting = Task { [weak self, lighter] in
            for walk in missing {
                guard let found = await lighter.light(walk), !Task.isCancelled else { return }
                self?.lit[walk.id] = found
            }
        }
    }

    // MARK: Keeping and deleting

    func delete(_ gone: [DrawnWalk]) {
        guard !gone.isEmpty else { return }
        reveal = nil
        for walk in gone {
            store.delete(walk.id)
            lit[walk.id] = nil
            if !isExample { Task { [lighter] in await lighter.forget(walk.id) } }
        }
        let ids = Set(gone.map(\.id))
        set(walks.filter { !ids.contains($0.id) })
        if walks.isEmpty { scope = .day }
        framing += 1
        let offer = Undo(text: gone.count == 1 ? "Walk deleted" : "\(gone.count) walks deleted", walks: gone.map(\.walk))
        undo = offer
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if self?.undo?.id == offer.id { self?.undo = nil }
        }
    }

    func undoDelete() {
        guard let undo else { return }
        self.undo = nil
        put(back: undo.walks)
    }

    private func put(back some: [Walk]) {
        for walk in some { do { try store.write(walk) } catch { question = .cannotSave } }
        set(walks + some.map(DrawnWalk.init))
        if let last = some.max(by: { $0.start < $1.start }) {
            dayDate = days.first { $0.walks.contains { $0.id == last.id } }?.date
        }
        framing += 1
        lightStreets()
    }

    func backup() -> Data { Backup.write(walks.map(\.walk)) }

    /// Adds what the backup has and the phone doesn't. Nothing on the phone changes.
    func restore(_ url: URL) {
        let mayRead = url.startAccessingSecurityScopedResource()
        defer { if mayRead { url.stopAccessingSecurityScopedResource() } }
        do {
            let here = Set(walks.map(\.id))
            put(back: try Backup.read(Data(contentsOf: url)).filter { !here.contains($0.id) && $0.end != nil })
        } catch { question = .badBackup(error as? Backup.Trouble) }
    }
}
