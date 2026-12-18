import Foundation

// MARK: PT plans and logs, the same shapes as the web app (src/pt/programme.ts)

struct PtExercise: Codable, Hashable {
    var name: String
    var sets: Int
    var reps: String
    var kg: Double?
    var restSec: Int
    var note: String?
    var alt: String?
    var prog: String?
}
struct PtDay: Codable, Hashable { var name: String; var exercises: [PtExercise] }
struct PtPlan: Codable, Hashable { var id: String; var name: String; var days: [PtDay] }

struct PtSetLog: Codable, Hashable {
    var reps: Double?
    var kg: Double?
    var done: Bool
    var missed: Bool?
    var warmup: Bool?
    var rpe: Double?
    var hr: Double?
}
struct PtExerciseLog: Codable, Hashable { var name: String; var target: String; var sets: [PtSetLog]; var swappedFrom: String? }
struct PtSessionLog: Codable, Hashable {
    var at: String
    var planId: String
    var planName: String
    var day: String
    var exercises: [PtExerciseLog]
    var note: String?
    var minutes: Int
    var source: String?
    var avgHr: Double?
}
struct PtDoc: Codable { var plan: PtPlan?; var logs: [PtSessionLog] }

extension ServerAPI {
    private struct PtWrap: Decodable { var pt: PtDoc }
    private struct LogBody: Encodable { var log: PtSessionLog }
    private struct StrengthSummary: Encodable {
        var kind = "strength"; var name: String; var start: String; var durationS: Int; var distanceM = 0; var avgSpeedKmh = 0
        var reps: Int; var volumeKg: Int?; var avgHr: Int?; var maxHr: Int?; var source: String
    }
    static func pt() async throws -> PtDoc { (try await request("/api/pt") as PtWrap).pt }
    /// Saves the session to the PT log and to History.
    static func logPt(_ log: PtSessionLog, maxHr: Double? = nil) async throws {
        let _: OK = try await request("/api/pt/log", method: "POST", body: LogBody(log: log))
        let sets = log.exercises.flatMap(\.sets).filter { $0.missed != true && $0.warmup != true }
        let vol = sets.reduce(0.0) { $0 + ($1.kg ?? 0) * ($1.reps ?? 0) }
        let s = StrengthSummary(name: "\(log.planName): \(log.day)", start: log.at, durationS: log.minutes * 60,
                                reps: Int(sets.reduce(0.0) { $0 + ($1.reps ?? 0) }), volumeKg: vol > 0 ? Int(vol.rounded()) : nil,
                                avgHr: log.avgHr.map { Int($0.rounded()) }, maxHr: maxHr.map { Int($0.rounded()) }, source: log.source == "watch" ? "watch" : "phone")
        let _: OK = try await request("/api/activity/workouts", method: "POST", body: s)
    }
}

// MARK: Targets (a port of src/pt/progress.ts: double / linear progression, missed sets, stalls)

enum Progression {
    struct Target { var kg: Double?; var reps: Int?; var why: String; var deload = false }

    static func bottom(_ reps: String) -> Int? {
        if reps.hasSuffix("s") || reps.hasSuffix("m") { return nil }
        return Int(reps.prefix { $0.isNumber })
    }
    static func top(_ reps: String) -> Int? {
        let parts = reps.split(separator: "-").map { String($0) }
        guard let last = parts.last, let v = Int(last), parts.allSatisfy({ Int($0) != nil }) else { return nil }
        return v
    }
    private static func norm(_ s: String) -> String { s.lowercased().filter { $0.isLetter || $0.isNumber } }

    static func history(_ name: String, _ logs: [PtSessionLog]) -> [PtExerciseLog] {
        let n = norm(name)
        return logs.sorted { $0.at < $1.at }.flatMap { l in l.exercises.filter { norm($0.name) == n && $0.sets.contains { $0.warmup != true } } }
    }
    private static func topKg(_ sets: [PtSetLog]) -> Double? { sets.filter { $0.missed != true && $0.warmup != true }.compactMap(\.kg).max() }
    private static func step(_ kg: Double) -> Double { kg < 10 ? 1 : 2.5 }
    private static func half(_ v: Double) -> Double { (v * 2).rounded() / 2 }
    private static func fmt(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(format: "%.1f", v) }

    static func target(_ ex: PtExercise, _ logs: [PtSessionLog]) -> Target {
        let hist = history(ex.name, logs)
        let lo = bottom(ex.reps), hi = top(ex.reps)
        let timed = ex.reps.hasSuffix("s") || ex.reps.hasSuffix("m")
        guard let last = hist.last else {
            if let kg = ex.kg { return Target(kg: kg, reps: lo, why: "First time: the weight from your plan.") }
            return Target(kg: nil, reps: lo, why: timed ? "First time: hold with good form." : "First time: pick a weight you could lift for two more reps.")
        }
        let sets = last.sets.filter { $0.warmup != true }
        let kg = topKg(sets)
        let missed = sets.contains { $0.missed == true }
        let minReps = Int(sets.map { $0.reps ?? 0 }.min() ?? 0)
        let allTop = hi != nil && !sets.isEmpty && !missed && sets.allSatisfy { Int($0.reps ?? 0) >= hi! }
        if timed { return Target(kg: kg, reps: nil, why: allTop ? "Every hold reached \(ex.reps) last time: add 5 seconds." : "Aim to hold \(ex.reps) on every set.") }
        let mode = ex.prog ?? ((kg ?? 0) == 0 ? "reps" : (lo != nil && hi != nil && hi! > lo! ? "double" : "linear"))
        if let kg, hist.count >= 3 {
            let last3 = hist.suffix(3)
            let same = last3.allSatisfy { topKg($0.sets) == kg }
            let reached = last3.contains { l in let w = l.sets.filter { $0.warmup != true }; return hi != nil && !w.contains { $0.missed == true } && w.allSatisfy { Int($0.reps ?? 0) >= hi! } }
            let first = last3.first!.sets.filter { $0.warmup != true }.map { $0.reps ?? 0 }.min() ?? 0
            let improving = mode == "double" && Double(minReps) > first
            if same && !reached && !improving {
                let d = half(kg * 0.9)
                return Target(kg: d, reps: lo, why: "Stuck at \(fmt(kg)) kg for three sessions: a 10% deload to \(fmt(d)) kg.", deload: true)
            }
        }
        guard let kg, kg > 0, mode != "reps" else {
            if let hi, minReps >= hi, !missed { return Target(kg: kg, reps: hi, why: "Every set reached \(hi). Try a harder version or add weight.") }
            let t = max(lo ?? 1, min(hi ?? minReps + 1, minReps + 1))
            return Target(kg: kg, reps: t, why: "Lowest set last time was \(minReps). Aim for \(t) on every set.")
        }
        if missed { return Target(kg: kg, reps: lo, why: "You missed a set at \(fmt(kg)) kg, so the weight stays. Missed reps never add load.") }
        if mode == "linear" {
            let want = hi ?? lo ?? 5
            if sets.allSatisfy({ Int($0.reps ?? 0) >= want }) { let n = kg + step(kg); return Target(kg: n, reps: want, why: "Every set of \(want) done at \(fmt(kg)) kg: add \(fmt(n - kg)) kg.") }
            return Target(kg: kg, reps: want, why: "Stay at \(fmt(kg)) kg until every set reaches \(want).")
        }
        if allTop { let n = kg + step(kg); return Target(kg: n, reps: lo, why: "Every set hit \(hi!) at \(fmt(kg)) kg: add \(fmt(n - kg)) kg, back to \(lo ?? hi!) reps.") }
        let aim = min(hi ?? minReps + 1, max(lo ?? 1, minReps + 1))
        return Target(kg: kg, reps: aim, why: "Same \(fmt(kg)) kg: aim for \(aim) reps on every set.")
    }
}

// MARK: A strength session in progress, shared by the iPhone (with its Live Activity) and the watch

@Observable @MainActor
final class StrengthSession {
    static let shared = StrengthSession()

    enum SetState: Int, Codable { case todo, done, missed }
    struct SetRow: Codable, Hashable { var reps: Double; var kg: Double; var state: SetState = .todo; var rpe: Double?; var hr: Double? }
    struct Item: Codable, Hashable { var ex: PtExercise; var name: String; var sets: [SetRow]; var why: String }
    struct Snapshot: Codable { var plan: PtPlan; var dayIndex: Int; var items: [Item]; var current: Int; var restUntil: Date?; var restTotal: Double; var started: Date; var source: String; var hrs: [Double] }

    // Plan and history, cached so it works offline.
    var plan: PtPlan? = Disk.load("pt-plan", as: PtPlan.self)
    var logs: [PtSessionLog] = Disk.load("pt-logs", as: [PtSessionLog].self) ?? []
    var loadError = ""

    // The live session.
    var running = false
    var dayIndex = 0
    var items: [Item] = []
    var current = 0
    var restUntil: Date?
    var restTotal: Double = 0
    var started = Date()
    var source = "phone"
    var heartRate: Double? { didSet { if let h = heartRate, h > 0, running { hrs.append(h) } } }
    private var hrs: [Double] = []
    var saved = ""

    /// Called after every change (the iPhone uses it to update the Live Activity).
    var onChange: (@MainActor () -> Void)?

    init() { restore() }

    var dayName: String { plan?.days[safe: dayIndex]?.name ?? "" }
    var item: Item? { items[safe: current] }
    var setIndex: Int? { item?.sets.firstIndex { $0.state == .todo } }
    var doneCount: Int { items.flatMap(\.sets).filter { $0.state != .todo }.count }
    var totalCount: Int { items.flatMap(\.sets).count }
    var volumeKg: Double { items.flatMap(\.sets).filter { $0.state == .done }.reduce(0) { $0 + $1.kg * $1.reps } }
    var resting: Bool { (restUntil ?? .distantPast) > .now }
    var nextName: String? { items.indices.first { $0 > current && items[$0].sets.contains { $0.state == .todo } }.map { items[$0].name } }

    func load() async {
        do {
            let doc = try await ServerAPI.pt()
            plan = doc.plan; logs = doc.logs; loadError = ""
            Disk.save("pt-plan", plan); Disk.save("pt-logs", Array(logs.suffix(400)))
            NextSessionStore.save(plan: plan, next: nextDayIndex(), logs: logs)
        } catch { loadError = error.localizedDescription }
    }

    /// The day after the last one logged from this plan.
    func nextDayIndex() -> Int {
        guard let plan, !plan.days.isEmpty else { return 0 }
        guard let last = logs.last(where: { $0.planId == plan.id }), let i = plan.days.firstIndex(where: { $0.name == last.day }) else { return 0 }
        return (i + 1) % plan.days.count
    }

    func start(day: Int, source: String) {
        guard let plan, let d = plan.days[safe: day] else { return }
        dayIndex = day; self.source = source; started = .now; current = 0; restUntil = nil; hrs = []; saved = ""
        items = d.exercises.map { make($0, name: $0.name) }
        running = true
        changed()
    }

    private func make(_ ex: PtExercise, name: String) -> Item {
        var e = ex; e.name = name; if name != ex.name { e.kg = nil }
        let t = Progression.target(e, logs)
        let row = SetRow(reps: Double(t.reps ?? Progression.bottom(ex.reps) ?? 0), kg: t.kg ?? 0)
        return Item(ex: ex, name: name, sets: Array(repeating: row, count: max(1, ex.sets)), why: t.why)
    }

    /// Log the current set as done or missed, start the rest, and move on when the exercise is finished.
    func complete(missed: Bool = false) {
        guard items.indices.contains(current), let si = setIndex else { return }
        items[current].sets[si].state = missed ? .missed : .done
        items[current].sets[si].hr = heartRate
        // A missed set: about 10% less on the next one.
        if missed, si + 1 < items[current].sets.count { items[current].sets[si + 1].kg = ((items[current].sets[si].kg * 0.9) * 2).rounded() / 2 }
        let rest = Double(items[current].ex.restSec) * (missed ? 1.5 : 1) + (missed ? 30 : 0)
        if setIndex == nil, let next = items.indices.first(where: { $0 > current && items[$0].sets.contains { $0.state == .todo } }) { current = next }
        let finished = !items.flatMap(\.sets).contains { $0.state == .todo }
        if rest > 0 && !finished { restTotal = rest; restUntil = .now.addingTimeInterval(rest) } else { restUntil = nil }
        changed()
    }
    func setRPE(_ v: Double?) {
        guard items.indices.contains(current) else { return }
        if let i = items[current].sets.lastIndex(where: { $0.state != .todo }) { items[current].sets[i].rpe = v; changed() }
    }
    func adjust(reps: Double? = nil, kg: Double? = nil) {
        guard items.indices.contains(current), let si = setIndex else { return }
        // Change this set and the ones after it, as people usually keep the same weight.
        for j in si..<items[current].sets.count where items[current].sets[j].state == .todo {
            if let reps { items[current].sets[j].reps = max(0, reps) }
            if let kg { items[current].sets[j].kg = max(0, kg) }
        }
        changed()
    }
    func skipRest() { restUntil = nil; changed() }
    func addRest(_ s: Double = 30) { guard let r = restUntil else { return }; restUntil = r.addingTimeInterval(s); restTotal += s; changed() }
    func go(to i: Int) { guard items.indices.contains(i) else { return }; current = i; changed() }
    func nextExercise() {
        guard !items.isEmpty else { return }
        let order = Array(items.indices.dropFirst(current + 1)) + Array(items.indices.prefix(current))
        current = order.first { items[$0].sets.contains { $0.state == .todo } } ?? min(current + 1, items.count - 1)
        changed()
    }
    /// Machine taken: swap in the planned backup (or another exercise), keeping the sets and reps.
    func swap(to name: String) {
        guard items.indices.contains(current) else { return }
        let done = items[current].sets.filter { $0.state != .todo }
        var n = make(items[current].ex, name: name)
        for (i, d) in done.enumerated() where i < n.sets.count { n.sets[i] = d }
        items[current] = n
        changed()
    }

    func buildLog(note: String? = nil) -> PtSessionLog? {
        guard let plan, running else { return nil }
        let ex = items.compactMap { it -> PtExerciseLog? in
            let sets = it.sets.filter { $0.state != .todo }.map { PtSetLog(reps: $0.reps, kg: $0.kg > 0 ? $0.kg : nil, done: true, missed: $0.state == .missed ? true : nil, rpe: $0.rpe, hr: $0.hr.map { $0.rounded() }) }
            return sets.isEmpty ? nil : PtExerciseLog(name: it.name, target: it.ex.reps, sets: sets, swappedFrom: it.name != it.ex.name ? it.ex.name : nil)
        }
        guard !ex.isEmpty else { return nil }
        let avg = hrs.isEmpty ? nil : hrs.reduce(0, +) / Double(hrs.count)
        return PtSessionLog(at: ISO8601.string(started), planId: plan.id, planName: plan.name, day: dayName, exercises: ex, note: note,
                            minutes: max(1, Int(Date.now.timeIntervalSince(started) / 60)), source: source, avgHr: avg.map { $0.rounded() })
    }
    var maxHr: Double? { hrs.max() }

    /// Save to the server (and the local history so the next targets are right), then close the session.
    func finish(note: String? = nil) async {
        if let log = buildLog(note: note) {
            logs.append(log); Disk.save("pt-logs", Array(logs.suffix(400)))
            do { try await ServerAPI.logPt(log, maxHr: maxHr); saved = "Saved to your PT log and History." }
            catch { var q = Disk.load("pt-pending", as: [PtSessionLog].self) ?? []; q.append(log); Disk.save("pt-pending", q); saved = "Saved on this device; it'll sync when the server is reachable." }
        }
        running = false; items = []; restUntil = nil
        changed()
        NextSessionStore.save(plan: plan, next: nextDayIndex(), logs: logs)
    }
    func discard() { running = false; items = []; restUntil = nil; changed() }

    /// Send sessions saved while offline.
    func flushPending() async {
        let q = Disk.load("pt-pending", as: [PtSessionLog].self) ?? []
        guard !q.isEmpty, Settings.connected else { return }
        var left: [PtSessionLog] = []
        for l in q { do { try await ServerAPI.logPt(l) } catch { left.append(l) } }
        Disk.save("pt-pending", left)
    }

    private func changed() {
        if running, let plan { Disk.save("pt-live", Snapshot(plan: plan, dayIndex: dayIndex, items: items, current: current, restUntil: restUntil, restTotal: restTotal, started: started, source: source, hrs: hrs)) }
        else { try? FileManager.default.removeItem(at: Disk.url("pt-live")) }
        onChange?()
    }
    /// Pick up a session that was running when the app was closed (or woken by a Lock Screen button).
    private func restore() {
        guard let s = Disk.load("pt-live", as: Snapshot.self), Date.now.timeIntervalSince(s.started) < 4 * 3600 else { return }
        plan = plan ?? s.plan; dayIndex = s.dayIndex; items = s.items; current = s.current; restUntil = s.restUntil; restTotal = s.restTotal
        started = s.started; source = s.source; hrs = s.hrs; running = true
    }
}

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}

/// What the Home Screen widget shows: the next session, written to the shared app group.
@MainActor enum NextSessionStore {
    static let group = "group.uk.co.russellbridge.pulse"
    struct Info: Codable { var planName: String; var dayName: String; var exercises: [String]; var lastAt: Date?; var sessions7d: Int }
    static func save(plan: PtPlan?, next: Int, logs: [PtSessionLog]) {
        #if os(iOS)
        guard let d = UserDefaults(suiteName: group) else { return }
        guard let plan, let day = plan.days[safe: next] else { d.removeObject(forKey: "nextSession"); return }
        let week = Date.now.addingTimeInterval(-7 * 86400)
        let info = Info(planName: plan.name, dayName: day.name, exercises: day.exercises.map { "\($0.name) \($0.sets)×\($0.reps)" },
                        lastAt: logs.last.flatMap { ISO8601.parse($0.at) }, sessions7d: logs.filter { (ISO8601.parse($0.at) ?? .distantPast) > week }.count)
        d.set(try? JSONEncoder().encode(info), forKey: "nextSession")
        reloadWidgets()
        #endif
    }
    #if os(iOS)
    static var reloadWidgets: @MainActor () -> Void = {}
    #endif
}
