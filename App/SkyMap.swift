import MapLibre
import StarwalkCore
import SwiftUI

/// The ground: streets in dark blue, the ones that were walked lit, and the day's walk as stars. One map holds
/// all of it, so pulling back from a walk to the city is a single movement, and the map's own.
struct SkyMap: UIViewRepresentable {
    enum Ground: Equatable { case none, real, madeUp }
    var ground: Ground
    var exampleStreets: [(places: [Coordinate], isWide: Bool)]
    var shape: Constellation?
    var isShapeHidden: Bool
    var isWalking: Bool
    var streets: [[Coordinate]]
    var offStreet: [[Coordinate]]
    var readings: [Coordinate]
    var isPulledBack: Bool
    var frame: Framing?
    var dayZoom: Double
    var framing: Int
    var onPulledBack: () -> Void
    var onLetGo: () -> Void
    var onTap: (Coordinate, Double) -> Void

    func makeCoordinator() -> Keeper { Keeper(self) }

    func makeUIView(context: Context) -> MLNMapView {
        let config = URLSessionConfiguration.default
        config.httpAdditionalHeaders = ["User-Agent": StreetLighter.agent]
        MLNNetworkConfiguration.sharedManager.sessionConfiguration = config
        let map = MLNMapView(frame: CGRect(x: 0, y: 0, width: 400, height: 800), styleJSON: Keeper.style(ground))
        map.delegate = context.coordinator
        map.backgroundColor = .black
        map.isRotateEnabled = false
        map.isPitchEnabled = false
        map.logoView.isHidden = true
        map.attributionButton.isHidden = true // named in words instead (RootView)
        map.compassView.isHidden = true
        map.maximumZoomLevel = 18.5
        map.preferredFramesPerSecond = .maximum
        map.isAccessibilityElement = false
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Keeper.tapped))
        for other in map.gestureRecognizers ?? [] {
            if let other = other as? UITapGestureRecognizer, other.numberOfTapsRequired > 1 { tap.require(toFail: other) }
        }
        map.addGestureRecognizer(tap)
        context.coordinator.map = map
        // The style is read while the map is being made, before there is a delegate to tell
        if let style = map.style { context.coordinator.mapView(map, didFinishLoading: style) }
        return map
    }

    func updateUIView(_ map: MLNMapView, context: Context) { context.coordinator.update(self) }

    @MainActor
    final class Keeper: NSObject, @preconcurrency MLNMapViewDelegate {
        weak var map: MLNMapView?
        private var now: SkyMap
        private var drawn: SkyMap?
        private var style: MLNStyle?
        private var isTouched = false

        init(_ sky: SkyMap) { now = sky }

        func update(_ sky: SkyMap) {
            let before = now
            now = sky
            guard let map else { return }
            if before.ground != sky.ground {
                style = nil
                drawn = nil
                map.styleJSON = Keeper.style(sky.ground)
            }
            if before.framing != sky.framing || (before.frame != sky.frame && !isTouched) { move(isJump: drawn == nil) }
            draw()
        }

        private func move(isJump: Bool) {
            guard let map, let frame = now.frame else { return }
            isTouched = false
            let center = CLLocationCoordinate2D(latitude: frame.center.lat, longitude: frame.center.lon)
            if isJump || UIAccessibility.isReduceMotionEnabled || map.bounds.isEmpty {
                map.setCenter(center, zoomLevel: frame.zoom, animated: false)
                return
            }
            let altitude = MLNAltitudeForZoomLevel(frame.zoom, 0, frame.center.lat, map.bounds.size)
            let camera = MLNMapCamera(lookingAtCenter: center, altitude: altitude, pitch: 0, heading: 0)
            map.setCamera(camera, withDuration: now.isWalking ? 0.9 : 1.1, animationTimingFunction: CAMediaTimingFunction(controlPoints: 0.32, 0.72, 0, 1))
        }

        // MARK: Drawing

        private func draw() {
            guard let style else { return }
            let old = drawn
            drawn = now
            func set(_ name: String, _ features: [MLNShape & MLNFeature]) {
                (style.source(withIdentifier: name) as? MLNShapeSource)?.shape = MLNShapeCollectionFeature(shapes: features)
            }
            if old == nil, now.ground == .madeUp {
                set("made-up", now.exampleStreets.map { Keeper.line($0.places, ["wide": $0.isWide]) })
            }
            if old == nil || old?.streets != now.streets { set("lit", now.streets.map { Keeper.line($0) }) }
            if old == nil || old?.offStreet != now.offStreet { set("off", now.offStreet.map { Keeper.line($0) }) }
            if old == nil || old?.readings != now.readings { set("readings", now.readings.map { Keeper.spot($0) }) }
            if old == nil || old?.shape != now.shape || old?.isShapeHidden != now.isShapeHidden || old?.isWalking != now.isWalking {
                let shape = now.isShapeHidden ? nil : now.shape
                set("day", (shape?.lines ?? []).map { Keeper.line($0.places) })
                set("stars", (shape?.stars ?? []).map { Keeper.spot($0.place, ["size": $0.size, "last": $0.isLast]) })
            }
            if old == nil || old?.isPulledBack != now.isPulledBack || old?.dayZoom != now.dayZoom { fade(style, isQuick: old == nil) }
        }

        /// The city comes up out of the dark as one zooms out from the day, by the map itself on every frame
        private func fade(_ style: MLNStyle, isQuick: Bool) {
            let zoom = now.dayZoom
            func level(_ full: Double, isDay: Bool = false) -> NSExpression {
                if now.isPulledBack { return NSExpression(forConstantValue: isDay ? 0 : full) }
                let stops: [NSNumber: NSNumber] = isDay
                    ? [NSNumber(value: zoom - 1.4): 0, NSNumber(value: zoom - 0.5): NSNumber(value: full)]
                    : [NSNumber(value: zoom - 1.4): NSNumber(value: full), NSNumber(value: zoom - 0.35): 0]
                return NSExpression(forMLNInterpolating: .zoomLevelVariable, curveType: .linear, parameters: nil, stops: NSExpression(forConstantValue: stops))
            }
            let change = MLNTransition(duration: isQuick ? 0 : 0.7, delay: 0)
            for (name, full) in [("small", 0.42), ("wide", 0.75), ("made-small", 0.42), ("made-wide", 0.75), ("lit", 0.62), ("off", 0.62), ("day", 0.8)] {
                guard let layer = style.layer(withIdentifier: name) as? MLNLineStyleLayer else { continue }
                layer.lineOpacityTransition = change
                layer.lineOpacity = level(full, isDay: name == "day")
            }
            if let water = style.layer(withIdentifier: "water") as? MLNFillStyleLayer {
                water.fillOpacityTransition = change
                water.fillOpacity = level(0.16)
            }
        }

        private static func line(_ places: [Coordinate], _ attributes: [String: Any] = [:]) -> MLNPolylineFeature {
            let points = places.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) }
            let feature = MLNPolylineFeature(coordinates: points, count: UInt(points.count))
            feature.attributes = attributes
            return feature
        }
        private static func spot(_ place: Coordinate, _ attributes: [String: Any] = [:]) -> MLNPointFeature {
            let feature = MLNPointFeature()
            feature.coordinate = CLLocationCoordinate2D(latitude: place.lat, longitude: place.lon)
            feature.attributes = attributes
            return feature
        }

        // MARK: What the map says

        func mapView(_ mapView: MLNMapView, didFinishLoading style: MLNStyle) {
            style.setImage(Keeper.flare, forName: "flare")
            self.style = style
            drawn = nil
            draw()
            move(isJump: true)
        }

        func mapView(_ mapView: MLNMapView, regionWillChangeWith reason: MLNCameraChangeReason, animated: Bool) {
            if Keeper.isFinger(reason) { isTouched = true; now.onLetGo() }
        }
        func mapView(_ mapView: MLNMapView, regionDidChangeWith reason: MLNCameraChangeReason, animated: Bool) {
            guard Keeper.isFinger(reason), !now.isPulledBack else { return }
            if mapView.zoomLevel < now.dayZoom - 0.7 {
                now.onPulledBack()
            } else if mapView.zoomLevel < now.dayZoom + 0.3 {
                move(isJump: false) // the day comes back to its place
            }
        }
        private static func isFinger(_ reason: MLNCameraChangeReason) -> Bool {
            !reason.isDisjoint(with: [.gesturePan, .gesturePinch, .gestureZoomIn, .gestureZoomOut, .gestureOneFingerZoom])
        }

        @objc func tapped(_ tap: UITapGestureRecognizer) {
            guard let map else { return }
            let place = map.convert(tap.location(in: map), toCoordinateFrom: map)
            now.onTap(Coordinate(lat: place.latitude, lon: place.longitude), 24 * map.metersPerPoint(atLatitude: place.latitude))
        }

        /// The star a walk ended on
        static let flare: UIImage = {
            let side = 40.0
            return UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
                Palette.walkedUI.setFill()
                UIBezierPath(cgPath: FourPoints().path(in: CGRect(x: 0, y: 0, width: side, height: side)).cgPath).fill()
            }
        }()

        // MARK: The style

        static func style(_ ground: Ground) -> String {
            let blue = "#007190", pale = "#f5ecc2"
            let empty: [String: Any] = ["type": "geojson", "data": ["type": "FeatureCollection", "features": [Any]()]]
            var sources: [String: Any] = [:]
            for name in ["lit", "off", "day", "stars", "readings"] { sources[name] = empty }
            var layers: [[String: Any]] = [["id": "night", "type": "background", "paint": ["background-color": "#000000"]]]
            let round = ["line-cap": "round", "line-join": "round"]
            func width(_ stops: [Double]) -> [Any] { ["interpolate", ["exponential", 1.4], ["zoom"]] + stops.map { $0 as Any } }
            func line(_ id: String, _ source: String, _ color: String, _ stops: [Double], _ extra: [String: Any] = [:]) -> [String: Any] {
                var layer: [String: Any] = ["id": id, "type": "line", "source": source, "layout": round,
                                            "paint": ["line-color": color, "line-width": width(stops), "line-opacity": 0]]
                layer.merge(extra) { $1 }
                return layer
            }
            let small = [11, 0.4, 14, 0.9, 17, 3.5], wide = [10, 0.5, 14, 1.8, 17, 6]
            switch ground {
            case .real:
                sources["map"] = ["type": "vector", "url": "https://tiles.openfreemap.org/planet"]
                layers.append(["id": "water", "type": "fill", "source": "map", "source-layer": "water", "paint": ["fill-color": blue, "fill-opacity": 0]])
                let big = ["motorway", "trunk", "primary", "secondary", "tertiary"]
                layers.append(line("small", "map", blue, small, ["source-layer": "transportation", "filter": ["match", ["get", "class"], ["minor", "service", "track", "path"], true, false]]))
                layers.append(line("wide", "map", blue, wide, ["source-layer": "transportation", "filter": ["match", ["get", "class"], big, true, false]]))
            case .madeUp:
                sources["made-up"] = empty
                layers.append(line("made-small", "made-up", blue, small, ["filter": ["!=", ["get", "wide"], true]]))
                layers.append(line("made-wide", "made-up", blue, wide, ["filter": ["==", ["get", "wide"], true]]))
            case .none: break
            }
            layers.append(line("off", "off", pale, [11, 0.8, 14, 1.8, 17, 4]))
            layers.append(line("lit", "lit", pale, [11, 0.8, 14, 1.8, 17, 4]))
            layers.append(["id": "readings", "type": "circle", "source": "readings", "paint": ["circle-radius": 1.5, "circle-color": "#099197"]])
            layers.append(line("day", "day", pale, [10, 1, 14, 1.6, 17, 2]))
            let size: [Any] = ["interpolate", ["linear"], ["get", "size"], 0, 2.2, 1, 4.6]
            let isLast: [Any] = ["==", ["get", "last"], true]
            layers.append(["id": "stars", "type": "circle", "source": "stars", "filter": ["!", isLast],
                           "paint": ["circle-radius": size, "circle-color": pale, "circle-stroke-width": 2.5, "circle-stroke-color": "#000000"]])
            layers.append(["id": "last", "type": "symbol", "source": "stars", "filter": isLast,
                           "layout": ["icon-image": "flare", "icon-size": 0.8, "icon-allow-overlap": true, "icon-ignore-placement": true]])
            let json: [String: Any] = ["version": 8, "sources": sources, "layers": layers]
            return String(decoding: try! JSONSerialization.data(withJSONObject: json), as: UTF8.self)
        }
    }
}


/// A star with four points
struct FourPoints: Shape {
    func path(in rect: CGRect) -> Path {
        let c = CGPoint(x: rect.midX, y: rect.midY), r = min(rect.width, rect.height) / 2, waist = r * 0.12
        var path = Path()
        for i in 0..<4 {
            let a = Double(i) * .pi / 2 - .pi / 2, b = a + .pi / 4
            let tip = CGPoint(x: c.x + cos(a) * r, y: c.y + sin(a) * r)
            if i == 0 { path.move(to: tip) } else { path.addLine(to: tip) }
            let next = CGPoint(x: c.x + cos(a + .pi / 2) * r, y: c.y + sin(a + .pi / 2) * r)
            path.addQuadCurve(to: next, control: CGPoint(x: c.x + cos(b) * waist, y: c.y + sin(b) * waist))
        }
        path.closeSubpath()
        return path
    }
}
