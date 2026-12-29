import Foundation
import StarwalkCore

/// Finds the streets a walk ran along. It asks OpenFreeMap for the map squares the walk touched, once for each
/// walk, and keeps the result on the phone. The server sees which squares (about 2 km wide) were asked for,
/// never the path. Their terms: at most 4 requests at a time and a User-Agent of the app's own.
actor StreetLighter {
    static let agent = "Starwalk-iOS/0.1"
    private var template: String?
    private let folder: URL
    private let session: URLSession

    init() {
        folder = URL.cachesDirectory.appending(path: "Streets", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let config = URLSessionConfiguration.default
        config.httpAdditionalHeaders = ["User-Agent": StreetLighter.agent]
        config.httpMaximumConnectionsPerHost = 4
        config.timeoutIntervalForRequest = 20
        session = URLSession(configuration: config)
    }

    func kept(_ id: String) -> LitStreets? {
        guard let data = try? Data(contentsOf: file(id)), let lit = try? JSONDecoder().decode(LitStreets.self, from: data),
              lit.recipe == LitStreets.recipe else { return nil }
        return lit
    }

    func forget(_ id: String) { try? FileManager.default.removeItem(at: file(id)) }

    /// nil without a connection; it is asked again the next time the app opens
    func light(_ walk: DrawnWalk) async -> LitStreets? {
        if let kept = kept(walk.id) { return kept }
        let tiles = Array(TileID.along(walk.track.pieces.joined().map(\.place)))
        guard !tiles.isEmpty, tiles.count <= 400, let address = await address() else { return nil }
        var streets: [[Coordinate]] = []
        do {
            for from in stride(from: 0, to: tiles.count, by: 4) {
                try await withThrowingTaskGroup(of: [[Coordinate]].self) { group in
                    for tile in tiles[from..<min(from + 4, tiles.count)] {
                        let url = address.replacingOccurrences(of: "{z}", with: "\(tile.z)")
                            .replacingOccurrences(of: "{x}", with: "\(tile.x)").replacingOccurrences(of: "{y}", with: "\(tile.y)")
                        guard let url = URL(string: url) else { throw URLError(.badURL) }
                        group.addTask { [session] in
                            let (data, response) = try await session.data(from: url)
                            guard let status = (response as? HTTPURLResponse)?.statusCode, [200, 204, 404].contains(status) else { throw URLError(.badServerResponse) }
                            return status == 200 ? StreetTile.streets(in: data, at: tile) : []
                        }
                    }
                    for try await some in group { streets += some }
                }
            }
        } catch { return nil }
        let lit = LitStreets(track: walk.track, streets: streets)
        if let data = try? JSONEncoder().encode(lit) {
            try? data.write(to: file(walk.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
        return lit
    }

    private func address() async -> String? {
        if let template { return template }
        struct Index: Decodable { var tiles: [String] }
        guard let (data, _) = try? await session.data(from: URL(string: "https://tiles.openfreemap.org/planet")!),
              let index = try? JSONDecoder().decode(Index.self, from: data) else { return nil }
        template = index.tiles.first
        return template
    }

    private func file(_ id: String) -> URL { folder.appending(path: "\(id).json") }
}
