import Foundation

/// One square of the street map, as OpenFreeMap serves it (a Mapbox vector tile in OpenMapTiles' layout)
public struct TileID: Hashable, Sendable {
    public let z, x, y: Int
    public init(z: Int, x: Int, y: Int) {
        self.z = z
        self.x = x
        self.y = y
    }
    /// The most detailed squares the server has
    public static let deepest = 14

    public init(_ c: Coordinate, z: Int = TileID.deepest) {
        let n = Double(1 << z), lat = max(-85, min(85, c.lat)) * .pi / 180
        self.init(z: z, x: max(0, min(Int(n) - 1, Int((c.lon + 180) / 360 * n))),
                  y: max(0, min(Int(n) - 1, Int((1 - log(tan(lat) + 1 / cos(lat)) / .pi) / 2 * n))))
    }
    /// A place in the tile, 0 to 1 across and down
    func coordinate(_ u: Double, _ v: Double) -> Coordinate {
        let n = Double(1 << z)
        return Coordinate(lat: atan(sinh(.pi * (1 - 2 * (Double(y) + v) / n))) * 180 / .pi, lon: (Double(x) + u) / n * 360 - 180)
    }
    /// Every square that a line passes through or comes within `margin` meters of
    public static func along(_ places: some Sequence<Coordinate>, margin: Double = 30) -> Set<TileID> {
        var out = Set<TileID>()
        for c in places {
            let plane = Plane(origin: c)
            for (x, y) in [(-margin, -margin), (margin, -margin), (-margin, margin), (margin, margin)] {
                out.insert(TileID(plane.coordinate(Point(x, y))))
            }
        }
        return out
    }
}

/// Reads the lines of the streets out of a tile, and nothing else in it
public enum StreetTile {
    /// Ways one can't walk on
    static let notWalked: Set<String> = ["motorway", "motorway_construction", "rail", "transit", "ferry", "aerialway"]

    public static func streets(in data: Data, at tile: TileID) -> [[Coordinate]] {
        var out: [[Coordinate]] = []
        var file = Reader([UInt8](data))
        while let field = file.field() {
            guard field.number == 3, let layer = field.bytes else { continue }
            var name = "", extent = 4096.0, keys: [String] = [], values: [String] = [], features: [ArraySlice<UInt8>] = []
            var r = Reader(layer)
            while let f = r.field() {
                switch f.number {
                case 1: name = f.text
                case 2: if let b = f.bytes { features.append(b) }
                case 3: keys.append(f.text)
                case 4:
                    var v = Reader(f.bytes ?? []), text = ""
                    while let part = v.field() { if part.number == 1 { text = part.text } }
                    values.append(text)
                case 5: extent = max(1, Double(f.value))
                default: break
                }
            }
            guard name == "transportation" else { continue }
            for feature in features {
                var tags: [Int] = [], kind: UInt64 = 0, shape: [Int] = []
                var r = Reader(feature)
                while let f = r.field() {
                    switch f.number {
                    case 2: tags = f.numbers
                    case 3: kind = f.value
                    case 4: shape = f.numbers
                    default: break
                    }
                }
                guard kind == 2 else { continue } // lines
                var way = ""
                for i in stride(from: 0, to: tags.count - 1, by: 2) where keys.indices.contains(tags[i]) && keys[tags[i]] == "class" {
                    way = values.indices.contains(tags[i + 1]) ? values[tags[i + 1]] : ""
                }
                if notWalked.contains(way) { continue }
                for line in lines(shape) {
                    out.append(line.map { tile.coordinate(Double($0.0) / extent, Double($0.1) / extent) })
                }
            }
        }
        return out
    }

    private static func lines(_ shape: [Int]) -> [[(Int, Int)]] {
        var out: [[(Int, Int)]] = [], line: [(Int, Int)] = [], x = 0, y = 0, i = 0
        func step(_ n: Int) -> Int { (n >> 1) ^ -(n & 1) }
        while i < shape.count {
            let command = shape[i] & 7, times = shape[i] >> 3
            i += 1
            guard command == 1 || command == 2 else { continue }
            for _ in 0..<times {
                guard i + 1 < shape.count else { break }
                x = max(-100_000, min(100_000, x + step(shape[i])))
                y = max(-100_000, min(100_000, y + step(shape[i + 1])))
                i += 2
                if command == 1 {
                    if line.count > 1 { out.append(line) }
                    line = []
                }
                line.append((x, y))
            }
        }
        if line.count > 1 { out.append(line) }
        return out
    }

    /// Protocol Buffers, as much of it as a tile needs. Never reads past the end, whatever the bytes say.
    private struct Reader {
        struct Field {
            var number: Int
            var value: UInt64 = 0
            var bytes: ArraySlice<UInt8>?
            var text: String { String(decoding: bytes ?? [], as: UTF8.self) }
            var numbers: [Int] {
                var r = Reader(bytes ?? []), out: [Int] = []
                while let n = r.number() { out.append(Int(truncatingIfNeeded: n & 0xFFFF_FFFF)) }
                return out
            }
        }
        var bytes: ArraySlice<UInt8>
        init(_ bytes: [UInt8]) { self.bytes = bytes[...] }
        init(_ bytes: ArraySlice<UInt8>) { self.bytes = bytes }

        mutating func number() -> UInt64? {
            var out: UInt64 = 0, shift: UInt64 = 0
            while let b = bytes.popFirst() {
                out |= UInt64(b & 0x7F) << shift
                if b < 0x80 { return out }
                shift += 7
                if shift > 63 { return nil }
            }
            return nil
        }
        mutating func field() -> Field? {
            guard let key = number() else { return nil }
            var f = Field(number: Int(truncatingIfNeeded: key >> 3))
            switch key & 7 {
            case 0:
                guard let n = number() else { return nil }
                f.value = n
            case 1, 5:
                let size = key & 7 == 1 ? 8 : 4
                guard bytes.count >= size else { return nil }
                bytes = bytes.dropFirst(size)
            case 2:
                guard let n = number(), n <= UInt64(bytes.count) else { return nil }
                f.bytes = bytes.prefix(Int(n))
                bytes = bytes.dropFirst(Int(n))
            default: return nil
            }
            return f
        }
    }
}
