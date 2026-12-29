import SwiftUI
import UIKit

/// Sanzo Wada's combination #208, on black. Pale yellow is what you walked; blue is what is there.
enum Palette {
    static let walked = Color(red: 0xF5 / 255, green: 0xEC / 255, blue: 0xC2 / 255) // Sulphur Yellow
    static let walkedUI = UIColor(red: 0xF5 / 255, green: 0xEC / 255, blue: 0xC2 / 255, alpha: 1)
    static let ink = Color.white
    static let quiet = Color.white.opacity(0.62)
    static let faint = Color.white.opacity(0.32)
    static let tile = Color.white.opacity(0.07)
}
