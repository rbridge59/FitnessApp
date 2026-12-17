import Foundation
import HealthKit

/// Sends daily Apple Health values to your fitness server, so the web app has your own data without Home
/// Assistant. Hume (band and scales) arrives this way too, because the Hume app writes to Apple Health.
/// Runs when the app opens, at most once an hour; the first time it sends the last 60 days.
enum HealthUpload {
    private static let lastKey = "healthUploadAt"
    static var lastUpload: Date? { UserDefaults.standard.object(forKey: lastKey) as? Date }

    /// (key the server knows, HealthKit type, unit, sum per day or average)
    private static let quantities: [(String, HKQuantityTypeIdentifier, HKUnit, Bool)] = [
        ("steps", .stepCount, .count(), true),
        ("active_energy", .activeEnergyBurned, .kilocalorie(), true),
        ("exercise_time", .appleExerciseTime, .minute(), true),
        ("dietary_energy", .dietaryEnergyConsumed, .kilocalorie(), true),
        ("resting_heart_rate", .restingHeartRate, HKUnit.count().unitDivided(by: .minute()), false),
        ("hrv", .heartRateVariabilitySDNN, .secondUnit(with: .milli), false),
        ("respiratory_rate", .respiratoryRate, HKUnit.count().unitDivided(by: .minute()), false),
        ("blood_oxygen", .oxygenSaturation, .percent(), false),
        ("vo2_max", .vo2Max, HKUnit(from: "ml/kg*min"), false),
        ("weight", .bodyMass, .gramUnit(with: .kilo), false),
        ("body_fat", .bodyFatPercentage, .percent(), false),
        ("bmi", .bodyMassIndex, .count(), false),
        ("lean_body_mass", .leanBodyMass, .gramUnit(with: .kilo), false),
        ("blood_pressure_systolic", .bloodPressureSystolic, .millimeterOfMercury(), false),
        ("blood_pressure_diastolic", .bloodPressureDiastolic, .millimeterOfMercury(), false),
    ]

    private static let day: DateFormatter = { let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_GB_POSIX"); f.dateFormat = "yyyy-MM-dd"; return f }()

    static func runIfDue(force: Bool = false) async {
        guard Settings.connected, HealthStore.shared.available else { return }
        if !force, let last = lastUpload, Date.now.timeIntervalSince(last) < 3600 { return }
        let days = lastUpload.map { max(3, min(60, Int(Date.now.timeIntervalSince($0) / 86400) + 3)) } ?? 60
        do { try await send(days: days); UserDefaults.standard.set(Date.now, forKey: lastKey) }
        catch { print("Health upload failed:", error.localizedDescription) }
    }

    static func send(days: Int) async throws {
        let hs = HealthStore.shared
        var metrics: [String: [[AnyCodable]]] = [:]
        for (key, id, unit, sum) in quantities {
            var pts = await hs.daily(id, unit: unit, days: days, sum: sum)
            // Percentages come out of HealthKit as 0–1.
            if unit == .percent() { pts = pts.map { ($0.0, $0.1 * 100) } }
            if !pts.isEmpty { metrics[key] = pts.map { [.s(day.string(from: $0.0)), .d($0.1)] } }
        }
        let nights = await hs.sleepNights(days: days)
        func night(_ key: String, _ f: (SleepNight) -> Double, minutes: Bool) {
            let pts = nights.sorted { $0.key < $1.key }.map { (d, n) in [AnyCodable.s(day.string(from: d)), .d(minutes ? f(n) * 60 : f(n))] }
            if !pts.isEmpty { metrics[key] = pts }
        }
        night("sleep_hours", \.asleepH, minutes: false)
        night("sleep_deep", \.deepH, minutes: true)
        night("sleep_core", \.coreH, minutes: true)
        night("sleep_rem", \.remH, minutes: true)
        night("sleep_awake", \.awakeH, minutes: true)
        let _: ServerAPI.OK = try await ServerAPI.request("/api/devices/apple", method: "POST", body: Upload(metrics: metrics), timeout: 60)
    }

    private struct Upload: Encodable { var metrics: [String: [[AnyCodable]]] }
    /// A date string or a number, so each point encodes as ["2026-12-16", 7000].
    enum AnyCodable: Encodable {
        case s(String), d(Double)
        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self { case .s(let v): try c.encode(v); case .d(let v): try c.encode(v) }
        }
    }
}
