import Foundation
import HealthKit
import Observation

struct DaySummary: Identifiable, Hashable {
    var id: Date { day }
    var day: Date
    var recovery: Double?
    var sleep: Double?
    var sleepH: Double?
    var strain: Double?
}

struct Vital: Identifiable, Hashable {
    var id: String
    var label: String
    var unit: String
    var icon: String
    var today: Double?
    var baseline: Double?
    var series: [Point]
    var better: Better = .none
    enum Better { case up, down, none }
    struct Point: Hashable { var date: Date; var value: Double }

    /// Within the usual range (baseline ± a margin)?
    var status: String {
        guard let t = today, let b = baseline, b != 0 else { return "Learning" }
        let d = (t - b) / b
        if abs(d) < 0.08 { return "Normal" }
        return d > 0 ? "Above usual" : "Below usual"
    }
}

/// Everything the Today / Sleep / Recovery / Strain screens show, worked out from Apple Health.
@Observable @MainActor
final class HealthModel {
    static let shared = HealthModel()
    var loading = false
    var authorised = UserDefaults.standard.bool(forKey: "hkAuthorised")
    var error = ""
    var updated: Date?

    var scores = Scores()
    var night: SleepNight?
    var history: [DaySummary] = []
    var vitals: [Vital] = []
    var steps: Double = 0
    var activeKcal: Double = 0
    var workouts: [HKWorkout] = []
    var heartToday: [Vital.Point] = []
    var maxHR: Double = 185

    var recoveryByDay: [String: Double] {
        Dictionary(history.compactMap { d in d.recovery.map { (JournalStore.key(d.day), $0) } }, uniquingKeysWith: { a, _ in a })
    }

    func authorise() async {
        do { try await HealthStore.shared.requestAuthorization(); authorised = true; UserDefaults.standard.set(true, forKey: "hkAuthorised"); await refresh() }
        catch { self.error = error.localizedDescription }
    }

    func refresh() async {
        guard HealthStore.shared.available else { error = "Apple Health isn't available on this device."; return }
        loading = true; defer { loading = false }
        let hs = HealthStore.shared
        let cal = Calendar.current
        let today = cal.startOfDay(for: .now)
        let bpm = HKUnit.count().unitDivided(by: .minute())
        maxHR = ScoreEngine.estimatedMaxHR(birthYear: Settings.birthYear ?? hs.birthYear())

        async let rhrD = hs.daily(.restingHeartRate, unit: bpm, days: 31, sum: false)
        async let hrvD = hs.daily(.heartRateVariabilitySDNN, unit: .secondUnit(with: .milli), days: 31, sum: false)
        async let respD = hs.daily(.respiratoryRate, unit: bpm, days: 31, sum: false)
        async let kcalD = hs.daily(.activeEnergyBurned, unit: .kilocalorie(), days: 31, sum: true)
        async let stepsD = hs.daily(.stepCount, unit: .count(), days: 31, sum: true)
        async let spo2D = hs.daily(.oxygenSaturation, unit: .percent(), days: 31, sum: false)
        async let tempD = hs.daily(.appleSleepingWristTemperature, unit: .degreeCelsius(), days: 31, sum: false)
        async let vo2D = hs.daily(.vo2Max, unit: HKUnit(from: "ml/kg*min"), days: 120, sum: false)
        async let weightD = hs.daily(.bodyMass, unit: .gramUnit(with: .kilo), days: 120, sum: false)
        async let fatD = hs.daily(.bodyFatPercentage, unit: .percent(), days: 120, sum: false)
        async let sysD = hs.daily(.bloodPressureSystolic, unit: .millimeterOfMercury(), days: 120, sum: false)
        async let nightsA = hs.sleepNights(days: 31)
        async let hrToday = hs.samples(.heartRate, unit: bpm, from: today.addingTimeInterval(-6 * 3600))
        async let workoutsA = hs.workouts(from: cal.date(byAdding: .day, value: -30, to: today)!)

        let (rhr, hrv, resp, kcal, stepsDays, spo2, temp, vo2, weight, fat, sys) = await (rhrD, hrvD, respD, kcalD, stepsD, spo2D, tempD, vo2D, weightD, fatD, sysD)
        let nights = await nightsA
        let hr = await hrToday
        let allWorkouts = await workoutsA

        func on(_ s: [(Date, Double)], _ d: Date) -> Double? { s.first { cal.isDate($0.0, inSameDayAs: d) }?.1 }
        func base(_ s: [(Date, Double)], before d: Date) -> Double? { ScoreEngine.median(s.filter { $0.0 < d && $0.0 >= d.addingTimeInterval(-30 * 86400) }.map { $0.1 }) }

        // History: a recovery / sleep / strain score for each of the last 30 days (strain from active calories).
        var hist: [DaySummary] = []
        var prevStrain: Double?
        for offset in stride(from: 29, through: 0, by: -1) {
            let d = cal.date(byAdding: .day, value: -offset, to: today)!
            let n = nights[d]
            let sleep = n.map { ScoreEngine.sleepScore($0, needH: ScoreEngine.sleepNeed(previousStrain: prevStrain)).0 }
            let rec = ScoreEngine.recovery(hrv: on(hrv, d), hrvBase: base(hrv, before: d), rhr: on(rhr, d), rhrBase: base(rhr, before: d),
                                           resp: on(resp, d), respBase: base(resp, before: d), sleepScore: sleep).0
            let strain = on(kcal, d).map { ScoreEngine.strain(heartRates: [], maxHR: maxHR, activeKcal: $0).0 }
            hist.append(DaySummary(day: d, recovery: rec, sleep: sleep, sleepH: n?.asleepH, strain: strain))
            prevStrain = strain
        }

        // Today, in full detail.
        var s = Scores()
        night = nights[today]
        let yesterdayStrain = hist.dropLast().last?.strain
        s.sleepNeedH = ScoreEngine.sleepNeed(previousStrain: yesterdayStrain)
        if let n = night { let r = ScoreEngine.sleepScore(n, needH: s.sleepNeedH); s.sleep = r.0; s.sleepParts = r.1 }
        (s.recovery, s.recoveryParts) = ScoreEngine.recovery(hrv: on(hrv, today), hrvBase: base(hrv, before: today), rhr: on(rhr, today), rhrBase: base(rhr, before: today),
                                                             resp: on(resp, today), respBase: base(resp, before: today), sleepScore: s.sleep)
        let hrSinceMidnight = hr.filter { $0.0 >= today }
        (s.strain, s.trimp, s.zoneMinutes) = ScoreEngine.strain(heartRates: hrSinceMidnight, maxHR: maxHR, activeKcal: on(kcal, today))
        s.strainTarget = ScoreEngine.strainTarget(recovery: s.recovery)
        workouts = allWorkouts
        let intervals = allWorkouts.filter { $0.endDate >= today }.map { DateInterval(start: $0.startDate, end: $0.endDate) }
        let hrvRatio = on(hrv, today).flatMap { t in base(hrv, before: today).map { t / $0 } }
        (s.stress, s.stressByHour) = ScoreEngine.stress(heartRates: hrSinceMidnight, rhr: on(rhr, today) ?? base(rhr, before: today), maxHR: maxHR, hrvRatio: hrvRatio, workouts: intervals)
        (s.energy, s.energyByHour) = ScoreEngine.energy(recovery: s.recovery, sleep: s.sleep, wake: night?.end, strainSoFar: s.strain, stressByHour: s.stressByHour)
        if let i = hist.indices.last { hist[i].strain = s.strain; hist[i].recovery = s.recovery; hist[i].sleep = s.sleep }
        scores = s
        history = hist
        heartToday = hrSinceMidnight.map { .init(date: $0.0, value: $0.1) }
        steps = on(stepsDays, today) ?? 0
        activeKcal = on(kcal, today) ?? 0

        func vital(_ id: String, _ label: String, _ unit: String, _ icon: String, _ series: [(Date, Double)], scale: Double = 1, better: Vital.Better = .none) -> Vital {
            let pts = series.map { Vital.Point(date: $0.0, value: $0.1 * scale) }
            let last = pts.last
            let b = ScoreEngine.median(pts.filter { $0.date < (last?.date ?? .now) }.suffix(30).map(\.value))
            return Vital(id: id, label: label, unit: unit, icon: icon, today: last?.value, baseline: b, series: pts, better: better)
        }
        vitals = [
            vital("rhr", "Resting heart rate", "bpm", "heart.fill", rhr, better: .down),
            vital("hrv", "Heart rate variability", "ms", "waveform.path.ecg", hrv, better: .up),
            vital("resp", "Respiratory rate", "br/min", "lungs.fill", resp),
            vital("spo2", "Blood oxygen", "%", "drop.fill", spo2, scale: 100),
            vital("temp", "Wrist temperature", "°C", "thermometer.medium", temp),
            vital("vo2", "VO₂ max", "ml/kg/min", "figure.run", vo2, better: .up),
            vital("weight", "Weight", "kg", "scalemass.fill", weight),
            vital("fat", "Body fat", "%", "percent", fat, scale: 100, better: .down),
            vital("bp", "Blood pressure (systolic)", "mmHg", "heart.text.square.fill", sys, better: .down),
            vital("steps", "Steps", "", "figure.walk", stepsDays, better: .up),
        ].filter { !$0.series.isEmpty }
        updated = .now
        error = ""
    }
}
