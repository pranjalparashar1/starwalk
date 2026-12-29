import SwiftUI

@main
struct StarwalkApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color.black.ignoresSafeArea()
                Text("Starwalk").font(.largeTitle.bold())
            }
        }
    }
}
