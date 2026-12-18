import Foundation
import HealthKit
import WatchKit

/// Runs a strength workout on the watch: a HealthKit session (so heart rate comes in every few
/// seconds and it keeps going with the screen off), heart rate saved against each set, a tap on
/// the wrist when the rest is over, and on finish the workout goes to Apple Health and the sets
/// to your PT log and History.
@Observable @MainActor
final class StrengthRecorder: NSObject {
    static let shared = StrengthRecorder()
    var active = false
    var error = ""
    var kcal = 0.0
    private let store = HealthStore.shared.store
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var timer: Timer?
    private var restWasOn = false

    var s: StrengthSession { StrengthSession.shared }

    func start(day: Int) async {
        error = ""; kcal = 0
        s.start(day: day, source: "watch")
        active = true
        do {
            try await HealthStore.shared.requestAuthorization()
            let config = HKWorkoutConfiguration()
            config.activityType = .traditionalStrengthTraining
            config.locationType = .indoor
            let session = try HKWorkoutSession(healthStore: store, configuration: config)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: config)
            session.delegate = self; builder.delegate = self
            self.session = session; self.builder = builder
            session.startActivity(with: .now)
            try await builder.beginCollection(at: .now)
            WKInterfaceDevice.current().play(.start)
        } catch {
            // Logging sets still works without Health; there's just no heart rate.
            self.error = "Heart rate off: \(error.localizedDescription)"
        }
        startTimer()
    }

    /// Ticks once a second so the rest countdown can tap your wrist when it's over.
    private func startTimer() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                let on = self.s.resting
                if self.restWasOn && !on && self.s.restUntil != nil { WKInterfaceDevice.current().play(.notification); self.s.skipRest() }
                if let r = self.s.restUntil, r.timeIntervalSinceNow <= 3, r.timeIntervalSinceNow > 2 { WKInterfaceDevice.current().play(.click) }
                self.restWasOn = on
            }
        }
    }

    func lock() { WKInterfaceDevice.current().enableWaterLock() }

    func finish() async {
        timer?.invalidate()
        if let builder, let session {
            session.end()
            do {
                try await builder.endCollection(at: .now)
                try await builder.addMetadata(["PulseName": "\(s.plan?.name ?? "Strength"): \(s.dayName)"])
                _ = try await builder.finishWorkout()
            } catch { self.error = error.localizedDescription }
        }
        session = nil; builder = nil
        await s.finish()
        WKInterfaceDevice.current().play(.success)
        active = false
    }

    func discard() {
        timer?.invalidate()
        session?.end(); builder?.discardWorkout()
        session = nil; builder = nil
        s.discard(); active = false
    }
}

extension StrengthRecorder: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(_ s: HKWorkoutSession, didChangeTo to: HKWorkoutSessionState, from: HKWorkoutSessionState, date: Date) {}
    nonisolated func workoutSession(_ s: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in self.error = error.localizedDescription }
    }
}

extension StrengthRecorder: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilderDidCollectEvent(_ b: HKLiveWorkoutBuilder) {}
    nonisolated func workoutBuilder(_ b: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
        let bpm = HKUnit.count().unitDivided(by: .minute())
        let hr = b.statistics(for: HKQuantityType(.heartRate))?.mostRecentQuantity()?.doubleValue(for: bpm)
        let kc = b.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        Task { @MainActor in
            if let hr { StrengthSession.shared.heartRate = hr }
            if let kc { self.kcal = kc }
        }
    }
}
