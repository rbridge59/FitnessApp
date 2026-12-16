import Foundation
import HealthKit

/// Thin async layer over HealthKit. Works the same on iPhone and Apple Watch.
final class HealthStore {
    static let shared = HealthStore()
    let store = HKHealthStore()
    var available: Bool { HKHealthStore.isHealthDataAvailable() }

    static let quantityReads: [HKQuantityTypeIdentifier] = [
        .stepCount, .activeEnergyBurned, .basalEnergyBurned, .heartRate, .restingHeartRate,
        .heartRateVariabilitySDNN, .respiratoryRate, .oxygenSaturation, .vo2Max, .bodyMass,
        .bodyFatPercentage, .bodyMassIndex, .leanBodyMass, .appleExerciseTime, .distanceWalkingRunning,
        .distanceCycling, .bloodPressureSystolic, .bloodPressureDiastolic, .appleSleepingWristTemperature,
        .dietaryEnergyConsumed, .dietaryProtein, .dietaryCarbohydrates, .dietaryFatTotal, .dietaryWater,
        .runningPower, .runningSpeed, .cyclingPower, .cyclingCadence, .cyclingSpeed,
    ]
    /// Outdoor workouts recorded on the watch: the workout, its route and what the watch measured.
    static let workoutWrites: [HKQuantityTypeIdentifier] = [.activeEnergyBurned, .basalEnergyBurned, .distanceWalkingRunning, .distanceCycling, .heartRate]
    static let writes: [HKQuantityTypeIdentifier] = [.dietaryEnergyConsumed, .dietaryProtein, .dietaryCarbohydrates, .dietaryFatTotal, .dietaryWater]

    func requestAuthorization() async throws {
        guard available else { return }
        var read: Set<HKObjectType> = Set(Self.quantityReads.map { HKQuantityType($0) })
        read.insert(HKCategoryType(.sleepAnalysis))
        read.insert(HKObjectType.workoutType())
        read.insert(HKSeriesType.workoutRoute())
        read.insert(HKCharacteristicType(.dateOfBirth))
        read.insert(HKCharacteristicType(.biologicalSex))
        var write: Set<HKSampleType> = Set((Self.writes + Self.workoutWrites).map { HKQuantityType($0) })
        write.insert(HKObjectType.workoutType())
        write.insert(HKSeriesType.workoutRoute())
        try await store.requestAuthorization(toShare: write, read: read)
    }

    func birthYear() -> Int? { (try? store.dateOfBirthComponents())?.year }

    // MARK: Queries

    /// One value per calendar day (sum or average), oldest first.
    func daily(_ id: HKQuantityTypeIdentifier, unit: HKUnit, days: Int, sum: Bool) async -> [(Date, Double)] {
        let cal = Calendar.current
        let end = Date.now
        let start = cal.date(byAdding: .day, value: -days + 1, to: cal.startOfDay(for: end))!
        let type = HKQuantityType(id)
        let desc = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: type, predicate: HKQuery.predicateForSamples(withStart: start, end: end)),
            options: sum ? .cumulativeSum : .discreteAverage,
            anchorDate: cal.startOfDay(for: end),
            intervalComponents: DateComponents(day: 1))
        guard let coll = try? await desc.result(for: store) else { return [] }
        var out: [(Date, Double)] = []
        coll.enumerateStatistics(from: start, to: end) { s, _ in
            if let q = sum ? s.sumQuantity() : s.averageQuantity() { out.append((s.startDate, q.doubleValue(for: unit))) }
        }
        return out
    }

    func samples(_ id: HKQuantityTypeIdentifier, unit: HKUnit, from: Date, to: Date = .now) async -> [(Date, Double)] {
        let desc = HKSampleQueryDescriptor(
            predicates: [.quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: from, end: to))],
            sortDescriptors: [SortDescriptor(\.startDate)])
        let r = (try? await desc.result(for: store)) ?? []
        return r.map { ($0.startDate, $0.quantity.doubleValue(for: unit)) }
    }

    func latest(_ id: HKQuantityTypeIdentifier, unit: HKUnit, withinDays: Int = 120) async -> (Date, Double)? {
        let from = Date.now.addingTimeInterval(-Double(withinDays) * 86400)
        let desc = HKSampleQueryDescriptor(
            predicates: [.quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: from, end: .now))],
            sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 1)
        guard let s = (try? await desc.result(for: store))?.first else { return nil }
        return (s.startDate, s.quantity.doubleValue(for: unit))
    }

    func workouts(from: Date) async -> [HKWorkout] {
        let desc = HKSampleQueryDescriptor(predicates: [.workout(HKQuery.predicateForSamples(withStart: from, end: .now))], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)])
        return (try? await desc.result(for: store)) ?? []
    }

    /// Sleep nights keyed by the day you woke up. Nights run 6 pm to 6 pm. When several devices
    /// recorded the same night we keep the one with the most detail, so it isn't double counted.
    func sleepNights(days: Int) async -> [Date: SleepNight] {
        let cal = Calendar.current
        let from = cal.date(byAdding: .day, value: -days, to: cal.startOfDay(for: .now))!.addingTimeInterval(-6 * 3600)
        let desc = HKSampleQueryDescriptor(predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: HKQuery.predicateForSamples(withStart: from, end: .now))], sortDescriptors: [SortDescriptor(\.startDate)])
        let all = (try? await desc.result(for: store)) ?? []
        let byDay = Dictionary(grouping: all) { cal.startOfDay(for: $0.endDate.addingTimeInterval(6 * 3600)) }
        var out: [Date: SleepNight] = [:]
        for (day, list) in byDay {
            let bySource = Dictionary(grouping: list) { $0.sourceRevision.source.bundleIdentifier }
            let nights = bySource.values.compactMap(Self.night(from:))
            if let best = nights.max(by: { ($0.restorativeH > 0 ? 100 : 0) + $0.asleepH < ($1.restorativeH > 0 ? 100 : 0) + $1.asleepH }) { out[day] = best }
        }
        return out
    }

    private static func night(from samples: [HKCategorySample]) -> SleepNight? {
        var stages: [SleepNight.Stage] = []
        for s in samples {
            let kind: SleepNight.Kind
            switch HKCategoryValueSleepAnalysis(rawValue: s.value) {
            case .awake: kind = .awake
            case .asleepREM: kind = .rem
            case .asleepCore: kind = .core
            case .asleepDeep: kind = .deep
            case .asleepUnspecified: kind = .asleep
            case .inBed: kind = .inBed
            default: continue
            }
            stages.append(.init(kind: kind, start: s.startDate, end: s.endDate))
        }
        let asleep = stages.filter { [.rem, .core, .deep, .asleep].contains($0.kind) }
        guard let first = asleep.map(\.start).min(), let last = asleep.map(\.end).max() else { return nil }
        func hours(_ k: SleepNight.Kind) -> Double { stages.filter { $0.kind == k }.reduce(0) { $0 + $1.end.timeIntervalSince($1.start) } / 3600 }
        let asleepH = asleep.reduce(0) { $0 + $1.end.timeIntervalSince($1.start) } / 3600
        let bedStart = min(first, stages.filter { $0.kind == .inBed }.map(\.start).min() ?? first)
        let bedEnd = max(last, stages.filter { $0.kind == .inBed }.map(\.end).max() ?? last)
        let wakeUps = stages.filter { $0.kind == .awake && $0.start > first && $0.end < last && $0.end.timeIntervalSince($0.start) >= 120 }.count
        return SleepNight(start: bedStart, end: bedEnd, asleepH: asleepH, inBedH: bedEnd.timeIntervalSince(bedStart) / 3600,
                          deepH: hours(.deep), remH: hours(.rem), coreH: hours(.core), awakeH: hours(.awake), wakeUps: wakeUps,
                          stages: stages.filter { $0.kind != .inBed })
    }

    // MARK: Writing food

    func saveFood(kcal: Double, protein: Double?, carbs: Double?, fat: Double?, at date: Date, name: String) async throws {
        guard available else { return }
        let meta: [String: Any] = [HKMetadataKeyFoodType: name]
        var items: Set<HKSample> = [HKQuantitySample(type: HKQuantityType(.dietaryEnergyConsumed), quantity: .init(unit: .kilocalorie(), doubleValue: kcal), start: date, end: date, metadata: meta)]
        for (id, v) in [(HKQuantityTypeIdentifier.dietaryProtein, protein), (.dietaryCarbohydrates, carbs), (.dietaryFatTotal, fat)] {
            if let v, v > 0 { items.insert(HKQuantitySample(type: HKQuantityType(id), quantity: .init(unit: .gram(), doubleValue: v), start: date, end: date, metadata: meta)) }
        }
        let food = HKCorrelation(type: HKCorrelationType(.food), start: date, end: date, objects: items, metadata: meta)
        try await store.save(food)
    }

    func saveWater(ml: Double, at date: Date = .now) async throws {
        try await store.save(HKQuantitySample(type: HKQuantityType(.dietaryWater), quantity: .init(unit: .literUnit(with: .milli), doubleValue: ml), start: date, end: date))
    }
}
