import XCTest
@testable import StarwalkCore

final class StreetTests: XCTestCase {
    func testLightsTheStreetsThatWereWalked() {
        let city = MadeUpCity(), plane = city.plane
        var missed = 0.0, extra = 0.0
        for seed in 1...6 as ClosedRange<UInt64> {
            let walk = MadeUpWalk(city: city, start: 0, meters: 2500, seed: seed)
            let lit = LitStreets(track: Track(walk.fixes), streets: city.streets.map(\.places))
            func meters(_ line: [Point]) -> Double { zip(line, line.dropFirst()).reduce(0) { $0 + distance($1.0, $1.1) } }
            let truth = walk.truth.map(plane.point), lines = lit.streets.map { $0.map(plane.point) }
            func share(_ line: [Point], near other: [[Point]]) -> Double {
                var (hit, all) = (0.0, 0.0)
                for (a, b) in zip(line, line.dropFirst()) {
                    for k in 0..<10 {
                        let p = a + (b - a) * (Double(k) / 10), l = distance(a, b) / 10
                        all += l
                        if other.contains(where: { zip($0, $0.dropFirst()).contains { distance(p, from: $0, to: $1) < 3 } }) { hit += l }
                    }
                }
                return hit / max(1, all)
            }
            missed += (1 - share(truth, near: lines)) / 6
            let total = lines.reduce(0) { $0 + meters($1) }
            extra += lines.reduce(0) { $0 + meters($1) * (1 - share($1, near: [truth])) } / total / 6
        }
        print(String(format: "MEASURED streets: %.1f%% of the walked street left dark, %.1f%% of the lit street not walked", missed * 100, extra * 100))
        XCTAssertLessThan(missed, 0.08)
        XCTAssertLessThan(extra, 0.08)
    }
    func testAPathWithoutStreetsIsKept() {
        let walk = MadeUpWalk(city: MadeUpCity(), start: 0, meters: 800, seed: 2)
        let lit = LitStreets(track: Track(walk.fixes), streets: [])
        XCTAssertTrue(lit.streets.isEmpty)
        XCTAssertEqual(lit.offStreet.count, 1)
    }
    func testTileOfAPlace() {
        XCTAssertEqual(TileID(Coordinate(lat: 48.8584, lon: 2.2945)), TileID(z: 14, x: 8296, y: 5636)) // the Eiffel Tower
        let c = TileID(z: 14, x: 8296, y: 5636).coordinate(0.5, 0.5)
        XCTAssertEqual(TileID(c), TileID(z: 14, x: 8296, y: 5636))
    }
    func testReadsATile() {
        func varint(_ n: Int) -> [UInt8] { n < 128 ? [UInt8(n)] : [UInt8(n & 127) | 128] + varint(n >> 7) }
        func bytes(_ field: Int, _ b: [UInt8]) -> [UInt8] { varint(field << 3 | 2) + varint(b.count) + b }
        func zig(_ n: Int) -> Int { n >= 0 ? n * 2 : -n * 2 - 1 }
        func line(_ tag: Int) -> [UInt8] {
            let shape: [Int] = [9, zig(1000), zig(2048), 18, zig(50), zig(-20), zig(0), zig(100)]
            var feature: [UInt8] = bytes(2, varint(0) + varint(tag))
            feature += [3 << 3, 2]
            feature += bytes(4, shape.flatMap(varint))
            return bytes(2, feature)
        }
        var layer: [UInt8] = bytes(1, Array("transportation".utf8))
        layer += line(0)
        layer += line(1)
        layer += bytes(3, Array("class".utf8))
        layer += bytes(4, bytes(1, Array("minor".utf8)))
        layer += bytes(4, bytes(1, Array("rail".utf8)))
        layer += [5 << 3]
        layer += varint(4096)
        let data = Data(bytes(3, layer)), tile = TileID(z: 14, x: 8296, y: 5636)
        let streets = StreetTile.streets(in: data, at: tile)
        XCTAssertEqual(streets.count, 1)
        XCTAssertEqual(streets.first?.count, 3)
        XCTAssertEqual(streets[0][0], tile.coordinate(1000 / 4096, 0.5))
        // Broken bytes give fewer streets, never a crash
        for cut in 0..<data.count { _ = StreetTile.streets(in: data.prefix(cut), at: tile) }
        var chance = Chance(5)
        for _ in 0..<3000 {
            var broken = data
            broken[Int.random(in: 0..<data.count, using: &chance)] = UInt8.random(in: 0...255, using: &chance)
            _ = StreetTile.streets(in: broken, at: tile)
        }
    }
}
