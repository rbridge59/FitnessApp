import Foundation
import Observation

/// Small JSON file storage in the app's Documents folder.
enum Disk {
    static func url(_ name: String) -> URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(name + ".json") }
    static func load<T: Decodable>(_ name: String, as: T.Type) -> T? { (try? Data(contentsOf: url(name))).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    static func save<T: Encodable>(_ name: String, _ value: T) { try? JSONEncoder().encode(value).write(to: url(name), options: .atomic) }
}

/// Food log: kept on the device, saved to Apple Health, and synced with the server when connected.
/// Entries made offline are queued and sent later.
@Observable @MainActor
final class FoodStore {
    static let shared = FoodStore()
    var entries: [FoodEntry] = Disk.load("food", as: [FoodEntry].self) ?? []
    private var pending: [FoodEntry] = Disk.load("food-pending", as: [FoodEntry].self) ?? []
    var message = ""

    static let meals = ["Breakfast", "Lunch", "Dinner", "Snacks"]
    nonisolated static func meal(for d: Date) -> String {
        let h = Calendar.current.component(.hour, from: d)
        return h < 11 ? "Breakfast" : h < 15 ? "Lunch" : (h >= 17 && h < 22) ? "Dinner" : "Snacks"
    }

    func on(_ day: Date) -> [FoodEntry] { entries.filter { Calendar.current.isDate($0.date, inSameDayAs: day) }.sorted { $0.time < $1.time } }
    func totals(_ day: Date) -> (kcal: Double, protein: Double, carbs: Double, fat: Double) {
        on(day).reduce((0, 0, 0, 0)) { ($0.0 + $1.kcal, $0.1 + ($1.protein ?? 0), $0.2 + ($1.carbs ?? 0), $0.3 + ($1.fat ?? 0)) }
    }
    var recents: [FoodEntry] {
        var seen = Set<String>(); var out: [FoodEntry] = []
        for e in entries.sorted(by: { $0.time > $1.time }) where !seen.contains(e.name) { seen.insert(e.name); out.append(e) }
        return Array(out.prefix(15))
    }

    func add(_ e: FoodEntry) async {
        entries.insert(e, at: 0); persist()
        try? await HealthStore.shared.saveFood(kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat, at: e.date, name: e.name)
        if Settings.connected {
            do { try await ServerAPI.addFood(e); message = "Added \(e.name)." }
            catch { pending.append(e); persist(); message = "Added \(e.name) on this device; it will sync later." }
        } else { message = "Added \(e.name)." }
    }

    func remove(_ e: FoodEntry) async {
        entries.removeAll { $0.time == e.time }; pending.removeAll { $0.time == e.time }; persist()
        if Settings.connected { try? await ServerAPI.deleteFood(e) }
    }

    func sync() async {
        guard Settings.connected else { return }
        for e in pending { if (try? await ServerAPI.addFood(e)) != nil { pending.removeAll { $0.time == e.time } } }
        if let server = try? await ServerAPI.foodLog(days: 60) {
            let local = entries.filter { e in pending.contains { $0.time == e.time } }
            var byTime = Dictionary(server.map { ($0.time, $0) }, uniquingKeysWith: { a, _ in a })
            for e in local { byTime[e.time] = e }
            entries = byTime.values.sorted { $0.time > $1.time }
        }
        persist()
    }

    private func persist() { Disk.save("food", Array(entries.prefix(3000))); Disk.save("food-pending", pending) }
}

/// Recent "processed check" scans, kept on the device.
@Observable @MainActor
final class ScanHistory {
    static let shared = ScanHistory()
    struct Item: Codable, Identifiable, Hashable { var id: String { product.id }; var product: ProductInfo; var score: Int; var band: String; var at: Date }
    var items: [Item] = Disk.load("scans", as: [Item].self) ?? []
    func add(_ p: ProductInfo, _ v: Verdict) {
        items.removeAll { $0.product.id == p.id }
        items.insert(Item(product: p, score: v.score, band: v.band, at: .now), at: 0)
        items = Array(items.prefix(60)); Disk.save("scans", items)
    }
    func replace(_ list: [Item]) { items = list; Disk.save("scans", items) }
}

/// Journal: daily habits and how they line up with recovery and sleep.
/// Water, caffeine and alcohol also sync with the web app's habit log.
@Observable @MainActor
final class JournalStore {
    static let shared = JournalStore()
    struct Habit: Codable, Identifiable, Hashable { var id: String; var label: String; var icon: String; var question: String }
    struct Day: Codable, Hashable { var answers: [String: Bool] = [:]; var water = 0.0; var caffeineMg = 0.0; var alcoholUnits = 0.0 }

    static let habits: [Habit] = [
        .init(id: "late_caffeine", label: "Caffeine after 2 pm", icon: "cup.and.saucer.fill", question: "Caffeine after 2 pm?"),
        .init(id: "alcohol", label: "Alcohol", icon: "wineglass.fill", question: "Any alcohol?"),
        .init(id: "late_meal", label: "Late meal", icon: "fork.knife", question: "Ate within 2 hours of bed?"),
        .init(id: "screens", label: "Screens in bed", icon: "iphone", question: "Screens in bed?"),
        .init(id: "sunlight", label: "Morning sunlight", icon: "sun.max.fill", question: "Got outside in the morning?"),
        .init(id: "stretch", label: "Stretching", icon: "figure.cooldown", question: "Stretched or did mobility?"),
        .init(id: "sauna", label: "Sauna or cold", icon: "drop.fill", question: "Sauna or cold plunge?"),
        .init(id: "stressful", label: "Stressful day", icon: "brain.head.profile", question: "Stressful day?"),
        .init(id: "travel", label: "Travel", icon: "airplane", question: "Travelled?"),
        .init(id: "ill", label: "Feeling ill", icon: "thermometer.medium", question: "Feeling unwell?"),
    ]

    var days: [String: Day] = Disk.load("journal", as: [String: Day].self) ?? [:]

    static func key(_ d: Date) -> String { let c = Calendar.current.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
    func day(_ d: Date) -> Day { days[Self.key(d)] ?? Day() }
    func set(_ d: Date, _ habit: String, _ v: Bool?) { var x = day(d); x.answers[habit] = v; days[Self.key(d)] = x; Disk.save("journal", days) }

    func log(_ kind: String, amount: Double, on d: Date = .now) async {
        var x = day(d)
        switch kind { case "water": x.water += amount; case "caffeine": x.caffeineMg += amount; default: x.alcoholUnits += amount }
        days[Self.key(d)] = x; Disk.save("journal", days)
        if kind == "water" { try? await HealthStore.shared.saveWater(ml: amount, at: d) }
        if Settings.connected { try? await ServerAPI.addHabit(HabitEntry(time: ISO8601.string(d), kind: kind, amount: amount)) }
    }

    /// For each habit: average next-morning recovery with vs without it (needs a few of each).
    struct Impact: Identifiable { var habit: Habit; var diff: Double; var days: Int; var id: String { habit.id } }
    func impact(recoveryByDay: [String: Double]) -> [Impact] {
        Self.habits.compactMap { h in
            var yes: [Double] = [], no: [Double] = []
            for (k, d) in days {
                guard let ans = d.answers[h.id], let date = Self.parse(k),
                      let next = Calendar.current.date(byAdding: .day, value: 1, to: date), let r = recoveryByDay[Self.key(next)] else { continue }
                if ans { yes.append(r) } else { no.append(r) }
            }
            guard yes.count >= 3, no.count >= 3 else { return nil }
            let diff = yes.reduce(0, +) / Double(yes.count) - no.reduce(0, +) / Double(no.count)
            return Impact(habit: h, diff: diff, days: yes.count)
        }
        .sorted { abs($0.diff) > abs($1.diff) }
    }
    static func parse(_ k: String) -> Date? { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; return f.date(from: k) }
}
