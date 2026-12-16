import Foundation
import HealthKit
import CoreLocation

/// Outdoor walks, runs and rides: the sport, one recorded point a second, stages (km splits) and
/// the link to the web app's History. Same shapes and rules as the web app (src/outdoor/track.ts).
enum OutdoorSport: String, Codable, CaseIterable, Identifiable {
    case walk, run, ride
    var id: String { rawValue }
    var name: String { switch self { case .walk: "Walk"; case .run: "Run"; case .ride: "Ride" } }
    var icon: String { switch self { case .walk: "figure.walk"; case .run: "figure.run"; case .ride: "figure.outdoor.cycle" } }
    var hkType: HKWorkoutActivityType { switch self { case .walk: .walking; case .run: .running; case .ride: .cycling } }
    var distanceType: HKQuantityType { HKQuantityType(self == .ride ? .distanceCycling : .distanceWalkingRunning) }
    /// History files walks and runs with runs, rides with the bike.
    var kind: String { self == .ride ? "bike" : "run" }
    init?(_ t: HKWorkoutActivityType) {
        switch t {
        case .walking, .hiking: self = .walk
        case .running: self = .run
        case .cycling: self = .ride
        default: return nil
        }
    }
}

struct OutdoorPoint: Codable, Hashable {
    var t: Date
    var lat: Double?
    var lon: Double?
    var alt: Double?
    var dist: Double        // metres from the start
    var speed: Double       // m/s
    var hr: Double?
    var steps: Double?      // steps so far
    var cad: Double?        // steps/min (walk, run) or rpm (ride)
    var power: Double?
    var coordinate: CLLocationCoordinate2D? { lat.flatMap { la in lon.map { CLLocationCoordinate2D(latitude: la, longitude: $0) } } }
}

struct OutdoorStage: Identifiable, Hashable {
    var id: Int { n }
    var n: Int
    var label: String
    var from: Int, to: Int
    var distance: Double, duration: Double
    var avgHr: Double?, maxHr: Double?
    var steps: Double?, cadence: Double?, power: Double?
    var up: Double, down: Double
    var partial: Bool
    var paceSPerKm: Double { distance > 0 ? duration / distance * 1000 : 0 }
    var speedKmh: Double { duration > 0 ? distance / duration * 3.6 : 0 }
}

enum StageSize: String, CaseIterable, Identifiable {
    case km, half, mile, steps
    var id: String { rawValue }
    var label: String { switch self { case .km: "Every km"; case .half: "Every 500 m"; case .mile: "Every mile"; case .steps: "Every 1,000 steps" } }
}

enum Outdoor {
    /// Cut a session into stages with the vitals for each (per km, 500 m, mile or 1,000 steps).
    static func stages(_ p: [OutdoorPoint], by: StageSize = .km) -> [OutdoorStage] {
        guard p.count > 1 else { return [] }
        let size: Double = by == .half ? 500 : by == .mile ? 1609.344 : 1000
        let useSteps = by == .steps
        if useSteps && !p.contains(where: { $0.steps != nil }) { return [] }
        func measure(_ x: OutdoorPoint) -> Double { useSteps ? (x.steps ?? 0) : x.dist }
        let base = measure(p[0])
        var out: [OutdoorStage] = []
        var from = 0, n = 1
        func close(_ to: Int, _ partial: Bool) {
            let seg = p[from...to]
            let a = p[from], b = p[to]
            let hr = seg.compactMap(\.hr).filter { $0 > 0 }
            let cad = seg.compactMap(\.cad).filter { $0 > 0 }
            let pw = seg.compactMap(\.power)
            var up = 0.0, down = 0.0
            var prev: Double?
            for x in seg { if let al = x.alt { if let pr = prev { let d = al - pr; if d > 0 { up += d } else { down -= d } }; prev = al } }
            let unit = by == .mile ? "mi" : by == .steps ? "k steps" : "km"
            let label: String
            if partial {
                label = useSteps ? String(format: "%.1f %@", (measure(b) - base) / 1000, unit) : String(format: "%.2f %@", (b.dist - p[0].dist) / (by == .mile ? 1609.344 : 1000), unit)
            } else {
                label = by == .half ? String(format: "%g km", Double(n) / 2) : "\(n) \(unit)"
            }
            out.append(OutdoorStage(n: n, label: label, from: from, to: to, distance: b.dist - a.dist, duration: b.t.timeIntervalSince(a.t),
                                    avgHr: hr.isEmpty ? nil : hr.reduce(0, +) / Double(hr.count), maxHr: hr.max(),
                                    steps: a.steps.flatMap { sa in b.steps.map { $0 - sa } }, cadence: cad.isEmpty ? nil : cad.reduce(0, +) / Double(cad.count),
                                    power: pw.isEmpty ? nil : pw.reduce(0, +) / Double(pw.count), up: up, down: down, partial: partial))
            from = to; n += 1
        }
        for i in 1..<p.count where measure(p[i]) - base >= Double(n) * size { close(i, false) }
        if from < p.count - 1, p[p.count - 1].t.timeIntervalSince(p[from].t) >= 10 { close(p.count - 1, true) }
        return out
    }

    static func pace(_ sPerKm: Double) -> String {
        guard sPerKm.isFinite, sPerKm > 0, sPerKm < 3600 else { return "–" }
        var m = Int(sPerKm) / 60, s = Int(sPerKm.rounded()) - m * 60
        if s == 60 { m += 1; s = 0 }
        return String(format: "%d:%02d", m, s)
    }
    static func clock(_ s: TimeInterval) -> String {
        let t = Int(s.rounded()), h = t / 3600, m = (t % 3600) / 60, x = t % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, x) : String(format: "%d:%02d", m, x)
    }
    static func defaultName(_ sport: OutdoorSport, _ start: Date) -> String {
        let h = Calendar.current.component(.hour, from: start)
        let part = h < 5 ? "Night" : h < 12 ? "Morning" : h < 17 ? "Afternoon" : h < 21 ? "Evening" : "Night"
        return "\(part) \(sport.name.lowercased())"
    }

    // MARK: Web app History (POST /api/activity/workouts and /api/activity/stream)

    private struct Summary: Encodable {
        var kind: String; var outdoor: String; var source = "watch"; var name: String; var start: String
        var durationS: Int; var distanceM: Int; var avgSpeedKmh: Double
        var avgHr: Int?; var maxHr: Int?; var avgPower: Int?; var maxPower: Int?; var avgCadence: Int?
        var climbM: Int; var descentM: Int; var kcal: Int?; var steps: Int?
    }
    private struct Packed: Encodable {
        var t0: Double; var t: [Int]; var d: [Double]; var v: [Double]; var alt: [Double]
        var p: [Double?]?; var cad: [Double?]?; var hr: [Double?]?; var lat: [Double?]?; var lon: [Double?]?; var st: [Double?]?
    }

    /// Send a finished session to the web app's History (needs the server and app key in Settings).
    static func upload(sport: OutdoorSport, name: String, points p: [OutdoorPoint], moving: TimeInterval, kcal: Double?) async throws {
        guard let first = p.first, let last = p.last else { return }
        let start = ISO8601.string(first.t)
        let hr = p.compactMap(\.hr).filter { $0 > 0 }, pw = p.compactMap(\.power), cad = p.compactMap(\.cad).filter { $0 > 0 }
        var up = 0.0, down = 0.0, prev: Double?
        for x in p { if let a = x.alt { if let pr = prev { let d = a - pr; if d > 0 { up += d } else { down -= d } }; prev = a } }
        func avg(_ v: [Double]) -> Int? { v.isEmpty ? nil : Int((v.reduce(0, +) / Double(v.count)).rounded()) }
        let dist = last.dist - first.dist
        let steps = first.steps.flatMap { a in last.steps.map { Int(($0 - a).rounded()) } }
        let s = Summary(kind: sport.kind, outdoor: sport.rawValue, name: name, start: start, durationS: Int(moving.rounded()), distanceM: Int(dist.rounded()),
                        avgSpeedKmh: moving > 0 ? (dist / moving * 36).rounded() / 10 : 0, avgHr: avg(hr), maxHr: hr.max().map { Int($0) },
                        avgPower: avg(pw), maxPower: pw.max().map { Int($0) }, avgCadence: avg(cad), climbM: Int(up.rounded()), descentM: Int(down.rounded()),
                        kcal: kcal.map { Int($0.rounded()) }, steps: steps)
        let t0 = first.t.timeIntervalSince1970 * 1000
        func col(_ f: (OutdoorPoint) -> Double?, _ digits: Double = 1) -> [Double?]? {
            p.contains { f($0) != nil } ? p.map { f($0).map { ($0 * digits).rounded() / digits } } : nil
        }
        let packed = Packed(t0: t0.rounded(), t: p.map { Int(($0.t.timeIntervalSince1970 * 1000 - t0) / 1000) }, d: p.map { ($0.dist * 10).rounded() / 10 },
                            v: p.map { ($0.speed * 100).rounded() / 100 }, alt: p.map { (($0.alt ?? 0) * 10).rounded() / 10 },
                            p: col(\.power), cad: col(\.cad), hr: col(\.hr), lat: col(\.lat, 1e6), lon: col(\.lon, 1e6), st: col(\.steps))
        let _: ServerAPI.OK = try await ServerAPI.request("/api/activity/workouts", method: "POST", body: s)
        let enc = start.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? start
        let _: ServerAPI.OK = try await ServerAPI.request("/api/activity/stream?start=\(enc)", method: "POST", body: packed, timeout: 60)
    }
}

// MARK: Reading a finished outdoor workout back from Apple Health (any app: Pulse, Apple's Workout app, Strava…)

extension HealthStore {
    /// Outdoor walks, runs, hikes and rides in the last `days`.
    func outdoorWorkouts(days: Int = 120) async -> [HKWorkout] {
        let all = await workouts(from: Date.now.addingTimeInterval(-Double(days) * 86400))
        return all.filter { OutdoorSport($0.workoutActivityType) != nil && ($0.metadata?[HKMetadataKeyIndoorWorkout] as? Bool) != true }
    }

    func route(of w: HKWorkout) async -> [CLLocation] {
        let routes = (try? await HKSampleQueryDescriptor(predicates: [.workoutRoute(HKQuery.predicateForObjects(from: w))], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)) ?? []
        var out: [CLLocation] = []
        for r in routes {
            do { for try await loc in HKWorkoutRouteQueryDescriptor(r).results(for: store) { out.append(loc) } } catch { continue }
        }
        return out.sorted { $0.timestamp < $1.timestamp }
    }

    /// Rebuild one point a second (or per GPS fix) with heart rate, steps, cadence, power and height.
    func outdoorPoints(_ w: HKWorkout) async -> [OutdoorPoint] {
        let sport = OutdoorSport(w.workoutActivityType) ?? .walk
        let locs = await route(of: w)
        let bpm = HKUnit.count().unitDivided(by: .minute())
        let hr = await samples(.heartRate, unit: bpm, from: w.startDate, to: w.endDate)
        let power = await samples(sport == .ride ? .cyclingPower : .runningPower, unit: .watt(), from: w.startDate, to: w.endDate)
        var rpm: [(Date, Double)] = []
        var stepSamples: [StepChunk] = []
        if sport == .ride { rpm = await samples(.cyclingCadence, unit: bpm, from: w.startDate, to: w.endDate) }
        else { stepSamples = await stepIntervals(from: w.startDate, to: w.endDate) }
        func near(_ s: [(Date, Double)], _ t: Date, within: TimeInterval) -> Double? {
            // Latest reading at or before t (or the first one just after), within a window.
            var best: (Date, Double)?
            for x in s { if x.0 <= t { best = x } else { if best == nil, x.0.timeIntervalSince(t) <= within { best = x }; break } }
            guard let b = best, abs(b.0.timeIntervalSince(t)) <= within else { return nil }
            return b.1
        }
        func stepsAt(_ t: Date) -> Double? {
            guard !stepSamples.isEmpty else { return nil }
            var total = 0.0
            for s in stepSamples {
                if s.end <= t { total += s.count }
                else if s.start < t { total += s.count * t.timeIntervalSince(s.start) / max(1, s.end.timeIntervalSince(s.start)) }
            }
            return total
        }
        var out: [OutdoorPoint] = []
        var dist = 0.0
        var prev: CLLocation?
        for loc in locs where loc.horizontalAccuracy >= 0 && loc.horizontalAccuracy <= 50 {
            if let p = prev {
                if loc.timestamp.timeIntervalSince(p.timestamp) < 1 { continue }
                dist += loc.distance(from: p)
            }
            let dt = prev.map { loc.timestamp.timeIntervalSince($0.timestamp) } ?? 1
            let speed = loc.speed >= 0 ? loc.speed : (prev.map { loc.distance(from: $0) / max(1, dt) } ?? 0)
            let steps = stepsAt(loc.timestamp)
            var cad: Double? = sport == .ride ? near(rpm, loc.timestamp, within: 15) : nil
            if sport != .ride, let s = steps, let back = out.last(where: { loc.timestamp.timeIntervalSince($0.t) >= 15 }), let bs = back.steps {
                let m = (s - bs) / loc.timestamp.timeIntervalSince(back.t) * 60
                cad = m > 20 ? m : nil
            }
            out.append(OutdoorPoint(t: loc.timestamp, lat: loc.coordinate.latitude, lon: loc.coordinate.longitude, alt: loc.verticalAccuracy >= 0 ? loc.altitude : nil,
                                    dist: dist, speed: speed, hr: near(hr, loc.timestamp, within: 30), steps: steps, cad: cad, power: near(power, loc.timestamp, within: 10)))
            prev = loc
        }
        return out
    }

    private struct StepChunk { var start: Date; var end: Date; var count: Double }
    private func stepIntervals(from: Date, to: Date) async -> [StepChunk] {
        let desc = HKSampleQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(.stepCount), predicate: HKQuery.predicateForSamples(withStart: from, end: to))], sortDescriptors: [SortDescriptor(\.startDate)])
        let r = (try? await desc.result(for: store)) ?? []
        // Several devices (phone and watch) both count steps; keep the source with the most.
        let bySource = Dictionary(grouping: r) { $0.sourceRevision.source.bundleIdentifier }
        let best = bySource.values.max { a, b in a.reduce(0) { $0 + $1.quantity.doubleValue(for: .count()) } < b.reduce(0) { $0 + $1.quantity.doubleValue(for: .count()) } } ?? []
        return best.map { StepChunk(start: $0.startDate, end: $0.endDate, count: $0.quantity.doubleValue(for: .count())) }
    }
}
