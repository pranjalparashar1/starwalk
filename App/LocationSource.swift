import CoreLocation
import StarwalkCore

/// Where readings come from. The recording doesn't know which one it has: the phone's, or a made-up walk.
@MainActor
protocol LocationSource: AnyObject {
    var onFix: ((Fix) -> Void)? { get set }
    var onRefused: (() -> Void)? { get set }
    /// The time it is for this source; a made-up walk goes faster than the clock
    var now: Double { get }
    func start()
    func stop()
}

/// The iPhone's own location. It goes on while the phone is locked, because the recording was started with the
/// app open and the app has the `location` background mode; the phone shows its blue sign for that meanwhile.
@MainActor
final class PhoneLocation: NSObject, LocationSource, CLLocationManagerDelegate {
    var onFix: ((Fix) -> Void)?
    var onRefused: (() -> Void)?
    var now: Double { Date().timeIntervalSince1970 }
    private let manager = CLLocationManager()
    private var session: CLBackgroundActivitySession?
    private var began = 0.0
    private var isOn = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false // a long stop on a bench must not end the walk
    }

    func start() {
        isOn = true
        began = now
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways: run()
        default: refuse()
        }
    }

    func stop() {
        isOn = false
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        session?.invalidate()
        session = nil
    }

    private func run() {
        guard session == nil else { return }
        if manager.accuracyAuthorization == .reducedAccuracy {
            manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Walk")
        }
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        session = CLBackgroundActivitySession()
        manager.startUpdatingLocation()
    }

    private func refuse() {
        stop()
        onRefused?()
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated {
            guard isOn else { return }
            switch self.manager.authorizationStatus {
            case .notDetermined: break
            case .authorizedWhenInUse, .authorizedAlways: run()
            default: refuse()
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        MainActor.assumeIsolated {
            guard isOn else { return }
            // The first ones can be from before the walk
            for l in locations where l.horizontalAccuracy > 0 && l.timestamp.timeIntervalSince1970 >= began - 1 {
                onFix?(Fix(
                    time: l.timestamp.timeIntervalSince1970, lat: l.coordinate.latitude, lon: l.coordinate.longitude,
                    accuracy: l.horizontalAccuracy, speed: l.speed, course: l.course, altitude: l.altitude))
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // "Don't know yet" comes and goes by itself; a refusal arrives as a change of authorization
    }
}

/// Plays a made-up walk in the made-up city, 25 seconds of it every second
@MainActor
final class MadeUpLocation: LocationSource {
    var onFix: ((Fix) -> Void)?
    var onRefused: (() -> Void)?
    private(set) var now = Date().timeIntervalSince1970
    let walk: MadeUpWalk
    private var play: Task<Void, Never>?

    init(city: MadeUpCity, trouble: MadeUpWalk.Trouble, seed: UInt64) {
        walk = MadeUpWalk(city: city, start: now, meters: 2400, seed: seed, trouble: trouble)
    }
    func start() {
        play = Task { [weak self, fixes = walk.fixes] in
            for fix in fixes {
                guard !Task.isCancelled, let self else { return }
                now = fix.time
                onFix?(fix)
                try? await Task.sleep(for: .milliseconds(40))
            }
        }
    }
    func stop() { play?.cancel() }
}
