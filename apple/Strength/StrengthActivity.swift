import ActivityKit
import Foundation

/// The Lock Screen / Dynamic Island view of a strength session in progress.
struct StrengthActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var exercise: String
        var setNumber: Int        // 0 when every set of this exercise is done
        var setCount: Int
        var target: String        // "8 × 60 kg"
        var restUntil: Date?
        var restTotal: Double
        var done: Int
        var total: Int
        var volumeKg: Double
        var next: String?
    }
    var planName: String
    var dayName: String
}

/// Shared with the widget extension: what the Home Screen widget shows.
struct NextSessionWidgetInfo: Codable {
    var planName: String; var dayName: String; var exercises: [String]; var lastAt: Date?; var sessions7d: Int
    static let group = "group.uk.co.russellbridge.pulse"
    static func load() -> NextSessionWidgetInfo? {
        guard let d = UserDefaults(suiteName: group)?.data(forKey: "nextSession") else { return nil }
        return try? JSONDecoder().decode(NextSessionWidgetInfo.self, from: d)
    }
}
