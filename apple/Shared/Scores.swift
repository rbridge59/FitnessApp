import Foundation

// Our own score formulas. Pure functions with no HealthKit, so they're easy to reason about.
// All scores are 0-100. Baselines are the median of the previous 30 days (at least 4 days).

struct SleepNight: Codable, Hashable {
    var start: Date
    var end: Date
    var asleepH: Double
    var inBedH: Double
    var deepH: Double
    var remH: Double
    var coreH: Double
    var awakeH: Double
    var wakeUps: Int
    var stages: [Stage] = []

    struct Stage: Codable, Hashable { var kind: Kind; var start: Date; var end: Date }
    enum Kind: String, Codable { case awake, rem, core, deep, asleep, inBed }

    var restorativeH: Double { deepH + remH }
    var efficiency: Double { inBedH > 0 ? min(1, asleepH / inBedH) : 1 }
}

struct DayInputs {
    var date: Date
    var night: SleepNight?
    var rhr: Double?
    var hrv: Double?
    var respiratory: Double?
    var activeKcal: Double?
    var steps: Double?
    var heartRates: [(Date, Double)] = []
    var workoutMinutes: Double = 0
}

struct ScorePart: Identifiable, Hashable { var id: String { label }; var label: String; var score: Double; var note: String }

struct Scores {
    var recovery: Double?
    var recoveryParts: [ScorePart] = []
    var sleep: Double?
    var sleepParts: [ScorePart] = []
    var sleepNeedH: Double = 7.5
    var strain: Double = 0
    var strainTarget: ClosedRange<Double> = 40...60
    var trimp: Double = 0
    var zoneMinutes: [Double] = [0, 0, 0, 0, 0]
    var stress: Double?
    var stressByHour: [(Date, Double)] = []
    var energy: Double?
    var energyByHour: [(Date, Double)] = []
}

enum ScoreEngine {
    static func clamp(_ v: Double, _ lo: Double = 0, _ hi: Double = 100) -> Double { max(lo, min(hi, v)) }
    static func median(_ v: [Double]) -> Double? {
        guard v.count >= 4 else { return nil }
        let s = v.sorted(); let m = s.count / 2
        return s.count % 2 == 1 ? s[m] : (s[m - 1] + s[m]) / 2
    }

    // MARK: Sleep

    static func sleepNeed(previousStrain: Double?) -> Double { 7.5 + ((previousStrain ?? 0) / 100) * 0.75 }

    static func sleepScore(_ n: SleepNight, needH: Double) -> (Double, [ScorePart]) {
        let duration = clamp(n.asleepH / needH * 100)
        let efficiency = clamp((n.efficiency - 0.7) / 0.25 * 100)
        let restorativeShare = n.asleepH > 0 ? n.restorativeH / n.asleepH : 0
        // Deep + REM around 40% of sleep is excellent; stage data missing (older watches) scores neutral.
        let restorative = n.deepH + n.remH > 0 ? clamp(restorativeShare / 0.40 * 100) : 70
        let interruptions = clamp(100 - Double(max(0, n.wakeUps - 1)) * 12)
        let score = duration * 0.5 + efficiency * 0.15 + restorative * 0.2 + interruptions * 0.15
        return (clamp(score), [
            ScorePart(label: "Hours vs need", score: duration, note: "\(hoursMinutes(n.asleepH)) of \(hoursMinutes(needH))"),
            ScorePart(label: "Efficiency", score: efficiency, note: "\(Int((n.efficiency * 100).rounded()))% of time in bed asleep"),
            ScorePart(label: "Restorative", score: restorative, note: n.deepH + n.remH > 0 ? "Deep \(hoursMinutes(n.deepH)) · REM \(hoursMinutes(n.remH))" : "No stage data"),
            ScorePart(label: "Interruptions", score: interruptions, note: "\(n.wakeUps) wake-ups"),
        ])
    }

    // MARK: Recovery

    static func recovery(hrv: Double?, hrvBase: Double?, rhr: Double?, rhrBase: Double?, resp: Double?, respBase: Double?, sleepScore: Double?) -> (Double?, [ScorePart]) {
        var parts: [(ScorePart, Double)] = []
        if let hrv, let hrvBase, hrvBase > 0 {
            let ratio = hrv / hrvBase
            parts.append((ScorePart(label: "HRV", score: clamp(70 + (ratio - 1) * 200), note: "\(hrv.r0) ms (usual \(hrvBase.r0))"), 0.45))
        }
        if let rhr, let rhrBase {
            parts.append((ScorePart(label: "Resting HR", score: clamp(75 - (rhr - rhrBase) * 7), note: "\(rhr.r0) bpm (usual \(rhrBase.r0))"), 0.25))
        }
        if let sleepScore { parts.append((ScorePart(label: "Sleep", score: sleepScore, note: "Sleep score \(sleepScore.r0)"), 0.25)) }
        if let resp, let respBase {
            parts.append((ScorePart(label: "Breathing", score: clamp(80 - abs(resp - respBase) * 25), note: "\(resp.r1) br/min (usual \(respBase.r1))"), 0.05))
        }
        guard !parts.isEmpty else { return (nil, []) }
        let w = parts.reduce(0) { $0 + $1.1 }
        return (clamp(parts.reduce(0) { $0 + $1.0.score * $1.1 } / w), parts.map { $0.0 })
    }

    // MARK: Strain (heart-rate zones, Edwards-style training impulse on a 0-100 curve)

    static func strain(heartRates: [(Date, Double)], maxHR: Double, activeKcal: Double?) -> (Double, Double, [Double]) {
        var zones = [Double](repeating: 0, count: 5)
        let sorted = heartRates.sorted { $0.0 < $1.0 }
        for i in sorted.indices.dropLast() {
            let mins = min(10, sorted[i + 1].0.timeIntervalSince(sorted[i].0) / 60)
            let pct = sorted[i].1 / maxHR
            let z = pct >= 0.9 ? 4 : pct >= 0.8 ? 3 : pct >= 0.7 ? 2 : pct >= 0.6 ? 1 : pct >= 0.5 ? 0 : -1
            if z >= 0 { zones[z] += mins }
        }
        var trimp = zones.enumerated().reduce(0) { $0 + $1.element * Double($1.offset + 1) }
        // Without much heart-rate data (watch off), fall back to active calories.
        if trimp < 10, let kcal = activeKcal { trimp = max(trimp, kcal / 4) }
        return (clamp(100 * (1 - exp(-trimp / 220))), trimp, zones)
    }

    /// Suggested strain for today, from recovery.
    static func strainTarget(recovery: Double?) -> ClosedRange<Double> {
        guard let r = recovery else { return 40...60 }
        return r >= 67 ? 60...80 : r >= 34 ? 40...60 : 15...35
    }

    // MARK: Stress (heart rate above resting while not exercising)

    static func stress(heartRates: [(Date, Double)], rhr: Double?, maxHR: Double, hrvRatio: Double?, workouts: [DateInterval]) -> (Double?, [(Date, Double)]) {
        guard let rhr else { return (nil, []) }
        let cal = Calendar.current
        let calm = heartRates.filter { s in !workouts.contains { $0.contains(s.0) } }
        let byHour = Dictionary(grouping: calm) { cal.dateInterval(of: .hour, for: $0.0)!.start }
        let span = max(10, (maxHR - rhr) * 0.35)
        let hrvAdj = hrvRatio.map { max(0, 1 - $0) * 60 } ?? 0
        let series = byHour.keys.sorted().map { hour -> (Date, Double) in
            let vals = byHour[hour]!.map { $0.1 }
            let avg = vals.reduce(0, +) / Double(vals.count)
            return (hour, clamp((avg - rhr - 5) / span * 100 + hrvAdj))
        }
        let recent = series.suffix(3).map { $0.1 }
        return (recent.isEmpty ? nil : recent.reduce(0, +) / Double(recent.count), series)
    }

    // MARK: Energy bank (charged by recovery and sleep, drained by strain and stress through the day)

    static func energy(recovery: Double?, sleep: Double?, wake: Date?, strainSoFar: Double, stressByHour: [(Date, Double)], now: Date = .now) -> (Double?, [(Date, Double)]) {
        let charge: Double? = switch (recovery, sleep) {
        case let (r?, s?): r * 0.6 + s * 0.4
        case let (r?, nil): r
        case let (nil, s?): s
        default: nil
        }
        guard let start = charge else { return (nil, []) }
        let wakeAt = wake ?? Calendar.current.startOfDay(for: now).addingTimeInterval(7 * 3600)
        var level = clamp(start + 5)
        var out: [(Date, Double)] = [(wakeAt, level)]
        var t = Calendar.current.dateInterval(of: .hour, for: wakeAt)!.end
        let awakeHours = max(1, now.timeIntervalSince(wakeAt) / 3600)
        let strainPerHour = strainSoFar * 0.35 / awakeHours
        let stressMap = Dictionary(stressByHour.map { ($0.0, $0.1) }, uniquingKeysWith: { a, _ in a })
        while t <= now {
            let hourStart = t.addingTimeInterval(-3600)
            let s = stressMap[hourStart] ?? 25
            level -= 2.2 + strainPerHour + max(0, s - 25) * 0.05
            level = clamp(level)
            out.append((t, level))
            t = t.addingTimeInterval(3600)
        }
        return (level, out)
    }

    static func estimatedMaxHR(birthYear: Int?) -> Double {
        guard let y = birthYear else { return 185 }
        let age = Double(Calendar.current.component(.year, from: .now) - y)
        return 208 - 0.7 * age    // Tanaka
    }
}
