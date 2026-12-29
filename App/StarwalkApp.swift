import SwiftUI

@main
struct StarwalkApp: App {
    var body: some Scene {
        WindowGroup { RootView().preferredColorScheme(.dark).tint(Palette.walked) }
    }
}
