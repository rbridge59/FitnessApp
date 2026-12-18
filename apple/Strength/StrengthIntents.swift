import AppIntents
import Foundation

// Buttons on the Lock Screen Live Activity. They run inside the Pulse app (in the background),
// so they change the same session you see on the phone, without opening it.

struct LogSetIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Log set"
    static var description = IntentDescription("Mark the current set as done and start the rest.")
    init() {}
    func perform() async throws -> some IntentResult {
        #if !WIDGET_EXTENSION
        await MainActor.run { StrengthSession.shared.complete() }
        #endif
        return .result()
    }
}

struct SkipRestIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Skip rest"
    init() {}
    func perform() async throws -> some IntentResult {
        #if !WIDGET_EXTENSION
        await MainActor.run { StrengthSession.shared.skipRest() }
        #endif
        return .result()
    }
}

struct NextExerciseIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Next exercise"
    init() {}
    func perform() async throws -> some IntentResult {
        #if !WIDGET_EXTENSION
        await MainActor.run { StrengthSession.shared.nextExercise() }
        #endif
        return .result()
    }
}
