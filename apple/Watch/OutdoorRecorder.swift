import Foundation
import HealthKit
import CoreLocation
import WatchKit

/// Records an outdoor walk, run or ride on the watch: a HealthKit workout session (heart rate every
/// few seconds, distance, calories, steps, power), GPS route, one point a second for the map and
/// stages, a tap on the wrist at every km, and on finish it's saved to Apple Health with the route
/// and sent to the web app's History.
@Observable
final class OutdoorRecorder: NSObject {
    static let shared = OutdoorRecorder()

    enum State { case idle, starting, running, paused, saving, done }
    var state: State = .idle
    var sport: OutdoorSport = .walk
    var error = ""

    // Live numbers
    var elapsed: TimeInterval = 0
    var distance = 0.0
    var heartRate: Double?
    var kcal = 0.0
    var steps: Double?
    var cadence: Double?
    var power: Double?
    var altitude: Double?
    var speed = 0.0
    var gpsAccuracy: Double?
    var points: [OutdoorPoint] = []
    var lastStage: OutdoorStage?
    var uploaded: String = ""

    private let store = HealthStore.shared.store
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var routeBuilder: HKWorkoutRouteBuilder?
    private let location = CLLocationManager()
    private var lastLocation: CLLocation?
    private var timer: Timer?
    private var announcedKm = 0
    private var startDate = Date()

    var stages: [OutdoorStage] { Outdoor.stages(points) }
    var coordinates: [CLLocationCoordinate2D] { points.compactMap(\.coordinate) }

    // MARK: Start / pause / end

    @MainActor func start(_ s: OutdoorSport) async {
        guard state == .idle || state == .done else { return }
        sport = s; error = ""; uploaded = ""
        state = .starting
        reset()
        do {
            try await HealthStore.shared.requestAuthorization()
            location.delegate = self
            location.desiredAccuracy = kCLLocationAccuracyBest
            location.distanceFilter = kCLDistanceFilterNone
            location.activityType = s == .ride ? .otherNavigation : .fitness
            location.requestWhenInUseAuthorization()

            let config = HKWorkoutConfiguration()
            config.activityType = s.hkType
            config.locationType = .outdoor
            let session = try HKWorkoutSession(healthStore: store, configuration: config)
            let builder = session.associatedWorkoutBuilder()
            let source = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: config)
            // Make sure steps (walk/run) and cadence/power from sensors (ride) are collected too.
            if s == .ride { for id in [HKQuantityTypeIdentifier.cyclingCadence, .cyclingPower] { source.enableCollection(for: HKQuantityType(id), predicate: nil) } }
            else { source.enableCollection(for: HKQuantityType(.stepCount), predicate: nil) }
            builder.dataSource = source
            session.delegate = self
            builder.delegate = self
            self.session = session; self.builder = builder
            routeBuilder = HKWorkoutRouteBuilder(healthStore: store, device: nil)
            startDate = .now
            session.startActivity(with: startDate)
            try await builder.beginCollection(at: startDate)
            location.startUpdatingLocation()
            WKInterfaceDevice.current().play(.start)
            await MainActor.run {
                state = .running
                startTimer()
            }
        } catch {
            await MainActor.run { self.error = error.localizedDescription; state = .idle }
        }
    }

    func pause() { session?.pause() }
    func resume() { session?.resume() }
    func end() {
        guard state == .running || state == .paused else { return }
        state = .saving
        timer?.invalidate()
        location.stopUpdatingLocation()
        session?.end()
    }
    func discard() {
        timer?.invalidate(); location.stopUpdatingLocation()
        session?.end(); builder?.discardWorkout()
        session = nil; builder = nil; routeBuilder = nil
        state = .idle
    }
    func close() { state = .idle; reset() }

    private func reset() {
        elapsed = 0; distance = 0; heartRate = nil; kcal = 0; steps = nil; cadence = nil; power = nil; altitude = nil; speed = 0
        points = []; lastStage = nil; announcedKm = 0; lastLocation = nil; gpsAccuracy = nil
    }

    // MARK: Once a second: a point for the map and stages, and the km tap

    private func startTimer() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
    }

    private func tick() {
        guard let builder else { return }
        elapsed = builder.elapsedTime
        guard state == .running else { return }
        let now = Date()
        let loc = lastLocation.flatMap { now.timeIntervalSince($0.timestamp) < 10 ? $0 : nil }
        if let l = loc, l.speed >= 0 { speed = l.speed }
        else if let back = points.last(where: { now.timeIntervalSince($0.t) >= 5 }) { speed = max(0, (distance - back.dist) / now.timeIntervalSince(back.t)) }
        if sport != .ride, let s = steps, let back = points.last(where: { now.timeIntervalSince($0.t) >= 15 }), let bs = back.steps, now.timeIntervalSince(back.t) > 0 {
            let m = (s - bs) / now.timeIntervalSince(back.t) * 60
            cadence = m > 20 ? m : nil
        }
        points.append(OutdoorPoint(t: now, lat: loc?.coordinate.latitude, lon: loc?.coordinate.longitude, alt: altitude, dist: distance, speed: speed,
                                   hr: heartRate, steps: steps, cad: cadence, power: power))
        let km = Int(distance / 1000)
        if km > announcedKm {
            announcedKm = km
            lastStage = Outdoor.stages(points).last { !$0.partial }
            WKInterfaceDevice.current().play(.notification)
        }
    }

    // MARK: Finishing: save to Apple Health with the route, then send to History

    @MainActor private func finish() async {
        guard let builder else { return }
        do {
            try await builder.endCollection(at: .now)
            let name = Outdoor.defaultName(sport, startDate)
            try await builder.addMetadata([HKMetadataKeyIndoorWorkout: false, "PulseName": name])
            guard let workout = try await builder.finishWorkout() else { throw APIError(message: "Apple Health didn't save the workout") }
            if let rb = routeBuilder { _ = try? await rb.finishRoute(with: workout, metadata: nil) }
            let moving = workout.duration
            let pts = points
            let s = sport
            let energy = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? kcal
            await MainActor.run { state = .done; WKInterfaceDevice.current().play(.success) }
            Disk.save("outdoor-last", pts)
            if Settings.connected, pts.count > 30 {
                do {
                    try await Outdoor.upload(sport: s, name: name, points: pts, moving: moving, kcal: energy)
                    await MainActor.run { uploaded = "Sent to your History" }
                } catch {
                    await MainActor.run { uploaded = "Not sent to History (\(error.localizedDescription)). Send it from Pulse on your iPhone." }
                }
            }
        } catch {
            await MainActor.run { self.error = error.localizedDescription; state = .done }
        }
        session = nil; self.builder = nil; routeBuilder = nil
    }
}

extension OutdoorRecorder: HKWorkoutSessionDelegate {
    func workoutSession(_ s: HKWorkoutSession, didChangeTo to: HKWorkoutSessionState, from: HKWorkoutSessionState, date: Date) {
        DispatchQueue.main.async {
            switch to {
            case .running: if self.state == .paused { self.state = .running; WKInterfaceDevice.current().play(.start) }
            case .paused: if self.state == .running { self.state = .paused; WKInterfaceDevice.current().play(.stop) }
            case .ended: Task { await self.finish() }
            default: break
            }
        }
    }
    func workoutSession(_ s: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { self.error = error.localizedDescription }
    }
}

extension OutdoorRecorder: HKLiveWorkoutBuilderDelegate {
    func workoutBuilderDidCollectEvent(_ b: HKLiveWorkoutBuilder) {}
    func workoutBuilder(_ b: HKLiveWorkoutBuilder, didCollectDataOf types: Set<HKSampleType>) {
        let bpm = HKUnit.count().unitDivided(by: .minute())
        var hr: Double?, kc: Double?, dist: Double?, st: Double?, pw: Double?, rpm: Double?
        for case let t as HKQuantityType in types {
            guard let stats = b.statistics(for: t) else { continue }
            switch t {
            case HKQuantityType(.heartRate): hr = stats.mostRecentQuantity()?.doubleValue(for: bpm)
            case HKQuantityType(.activeEnergyBurned): kc = stats.sumQuantity()?.doubleValue(for: .kilocalorie())
            case HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling): dist = stats.sumQuantity()?.doubleValue(for: .meter())
            case HKQuantityType(.stepCount): st = stats.sumQuantity()?.doubleValue(for: .count())
            case HKQuantityType(.runningPower), HKQuantityType(.cyclingPower): pw = stats.mostRecentQuantity()?.doubleValue(for: .watt())
            case HKQuantityType(.cyclingCadence): rpm = stats.mostRecentQuantity()?.doubleValue(for: bpm)
            default: break
            }
        }
        DispatchQueue.main.async {
            if let hr { self.heartRate = hr }
            if let kc { self.kcal = kc }
            if let dist { self.distance = dist }
            if let st { self.steps = st }
            if let pw { self.power = pw }
            if let rpm, self.sport == .ride { self.cadence = rpm }
        }
    }
}

extension OutdoorRecorder: CLLocationManagerDelegate {
    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let good = locations.filter { $0.horizontalAccuracy >= 0 && $0.horizontalAccuracy <= 50 }
        if let last = locations.last { DispatchQueue.main.async { self.gpsAccuracy = last.horizontalAccuracy } }
        guard !good.isEmpty else { return }
        routeBuilder?.insertRouteData(good) { _, _ in }
        DispatchQueue.main.async {
            guard let last = good.last else { return }
            self.lastLocation = last
            if last.verticalAccuracy >= 0 { self.altitude = self.altitude.map { $0 + (last.altitude - $0) * 0.2 } ?? last.altitude }
        }
    }
    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {}
}
