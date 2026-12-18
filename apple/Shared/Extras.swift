import Foundation
import Observation

// Features that came over from the web app: feature switches, fasting, medicines, food search and
// saved meals. Shapes match server/extras.mjs.

// MARK: Feature switches

struct FeatureInfo: Codable, Identifiable, Hashable { var id: String; var group: String; var label: String; var text: String; var on: Bool }

/// Which parts of Pulse are switched on. Set on the website or in Settings > Features here; the same
/// switches hide pages on the web app, the iPhone and the watch.
@MainActor @Observable final class Features {
    static let shared = Features()
    private(set) var list: [FeatureInfo] = []
    private(set) var on: [String: Bool] = (UserDefaults.standard.dictionary(forKey: "features.on") as? [String: Bool]) ?? [:]
    var error = ""

    /// Unknown switches count as on, except cycle tracking, which starts off.
    func isOn(_ id: String) -> Bool { on[id] ?? (id != "cycle") }

    private struct Reply: Decodable { var features: [FeatureInfo]; var on: [String: Bool] }

    func load() async {
        guard Settings.connected else { return }
        do { let r: Reply = try await ServerAPI.request("/api/features"); apply(r) } catch { self.error = error.localizedDescription }
    }
    func set(_ id: String, _ value: Bool) async {
        on[id] = value; save()
        do { let r: Reply = try await ServerAPI.request("/api/features", method: "PUT", body: [id: value]); apply(r) } catch { self.error = error.localizedDescription }
    }
    /// Watch: the phone sends its switches over.
    func replace(_ map: [String: Bool]) { on = map; save() }
    private func apply(_ r: Reply) { list = r.features; on = r.on; error = ""; save() }
    private func save() {
        UserDefaults.standard.set(on, forKey: "features.on")
        #if os(iOS)
        PhoneLink.shared.push()
        #endif
    }
}

// MARK: Fasting

struct FastStage: Codable, Hashable { var from: Double; var label: String; var text: String }
struct FastPreset: Codable, Hashable, Identifiable { var id: String; var label: String; var hours: Double }
struct FastRecord: Codable, Hashable, Identifiable { var start: String; var end: String; var targetH: Double; var hours: Double; var met: Bool; var id: String { start } }
struct FastCurrent: Codable, Hashable { var start: String; var targetH: Double; var hours: Double; var pct: Double; var endsAt: String; var stage: FastStage
    var startDate: Date { ISO8601.parse(start) ?? .now }
    var endDate: Date { ISO8601.parse(endsAt) ?? .now }
}
struct FastLast30: Codable, Hashable { var count: Int; var met: Int; var avgH: Double? }
struct FastStatus: Codable, Hashable { var current: FastCurrent?; var targetH: Double; var streak: Int; var last30: FastLast30; var history: [FastRecord]; var presets: [FastPreset] }

@MainActor @Observable final class FastingStore {
    static let shared = FastingStore()
    var status: FastStatus? = Disk.load("fasting", as: FastStatus.self)
    var error = ""

    func load() async { await call("/api/fasting") }
    func start(hours: Double, at: Date = .now) async { await call("/api/fasting/start", "POST", ["targetH": "\(hours)", "at": ISO8601.string(at)]) }
    func stop() async { await call("/api/fasting/stop", "POST", ["at": ISO8601.string(.now)]) }
    func cancel() async { await call("/api/fasting/cancel", "POST", [String: String]()) }

    private func call(_ path: String, _ method: String = "GET", _ body: (any Encodable)? = nil) async {
        do {
            let s: FastStatus = try await ServerAPI.request(path, method: method, body: body)
            status = s; error = ""; Disk.save("fasting", s)
            SharedState.saveFast(s.current)
        } catch { self.error = error.localizedDescription }
    }
}

/// Same stages as server/fasting.mjs, so the label moves on without a server round trip.
let fastStages: [FastStage] = [
    .init(from: 0, label: "Digesting", text: "Blood sugar rises and falls after your last meal."),
    .init(from: 4, label: "Settling", text: "Insulin falls back towards its baseline."),
    .init(from: 12, label: "Fat burning", text: "Your body leans more on stored fat for fuel."),
    .init(from: 16, label: "Deeper fast", text: "Ketone levels start to climb."),
    .init(from: 24, label: "Long fast", text: "Drink water and stop if you feel unwell."),
]
func hoursText(_ h: Double) -> String { "\(Int(h)):\(String(format: "%02d", Int((h - floor(h)) * 60)))" }

/// What the widgets and complications need, shared through the app group.
enum SharedState {
    static let group = UserDefaults(suiteName: "group.uk.co.russellbridge.pulse")
    static func saveFast(_ c: FastCurrent?) {
        guard let g = group else { return }
        if let c { g.set(c.startDate.timeIntervalSince1970, forKey: "fast.start"); g.set(c.targetH, forKey: "fast.target") }
        else { g.removeObject(forKey: "fast.start") }
        reloadWidgets()
    }
    static func fast() -> (start: Date, targetH: Double)? {
        guard let g = group, g.object(forKey: "fast.start") != nil else { return nil }
        return (Date(timeIntervalSince1970: g.double(forKey: "fast.start")), max(1, g.double(forKey: "fast.target")))
    }
    static var reloadWidgets: () -> Void = {}
}

// MARK: Medicines and supplements

struct StockInfo: Codable, Hashable { var stock: Double?; var daysLeft: Double?; var low: Bool }
struct Medicine: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var dose: String = ""
    var kind: String = "medicine"
    var times: [String] = []
    var days: [Int] = []          // Mon = 0; empty = every day
    var stock: Double?
    var perDose: Double = 1
    var refillAt: Double?
    var withFood = false
    var note: String = ""
    var active = true
    var remind = true
    var created: String?
    var stockInfo: StockInfo?
}
struct DoseToday: Codable, Hashable, Identifiable { var key: String; var medId: String; var name: String; var dose: String?; var kind: String?; var withFood: Bool?; var at: Double; var time: String; var state: String; var id: String { key } }
struct Adherence: Codable, Hashable { var due: Int; var taken: Int; var pct: Int? }
struct MedsView: Codable, Hashable { var items: [Medicine]; var today: [DoseToday]; var adherence: Adherence }

@MainActor @Observable final class MedsStore {
    static let shared = MedsStore()
    var view: MedsView? = Disk.load("meds", as: MedsView.self)
    var error = ""

    func load() async { await call("/api/meds") }
    func log(_ d: DoseToday, taken: Bool) async {
        struct B: Encodable { var medId: String; var key: String; var status: String }
        await call("/api/meds/log", "POST", B(medId: d.medId, key: d.key, status: taken ? "taken" : "skipped"))
    }
    func save(_ m: Medicine, isNew: Bool) async { await call(isNew ? "/api/meds/items" : "/api/meds/items/\(m.id)", isNew ? "POST" : "PUT", m) }
    func delete(_ m: Medicine) async { await call("/api/meds/items/\(m.id)", "DELETE") }

    private func call(_ path: String, _ method: String = "GET", _ body: (any Encodable)? = nil) async {
        do {
            let v: MedsView = try await ServerAPI.request(path, method: method, body: body)
            view = v; error = ""; Disk.save("meds", v)
            #if os(iOS)
            await MedReminders.schedule(v.items)
            #endif
        } catch { self.error = error.localizedDescription }
    }
}

// MARK: Food search and saved meals

struct Serving: Codable, Hashable { var g: Double; var label: String }
typealias Nutrients = [String: Double]
struct FoodHit: Codable, Hashable, Identifiable {
    var id: String
    var source: String            // mine, off, usda, meal, recipe
    var name: String
    var brand: String?
    var barcode: String?
    var per100: Nutrients?
    var serving: Serving?
    var portion: Nutrients?
    var mealId: String?
    var sourceLabel: String { ["mine": "You", "off": "Open Food Facts", "usda": "USDA", "meal": "Saved meal", "recipe": "Recipe"][source] ?? source }
}
struct FoodSearchReply: Codable { var results: [FoodHit]; var errors: [String] }
struct SavedMeal: Codable, Hashable, Identifiable { var id: String; var kind: String; var name: String; var servings: Double; var portion: Nutrients?; var uses: Int? }

extension ServerAPI {
    static func searchFood(_ q: String) async throws -> FoodSearchReply {
        try await request("/api/food/search?q=\(q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")")
    }
    static func savedMeals() async throws -> [SavedMeal] { (try await request("/api/food/meals") as MealsReply).meals }
    static func logMeal(_ id: String, servings: Double, meal: String) async throws -> [FoodEntry] {
        struct B: Encodable { var servings: Double; var time: String; var meal: String }
        return (try await request("/api/food/meals/\(id)/log", method: "POST", body: B(servings: servings, time: ISO8601.string(.now), meal: meal)) as EntriesReply).entries
    }
    private struct MealsReply: Decodable { var meals: [SavedMeal] }
    private struct EntriesReply: Decodable { var entries: [FoodEntry] }
}

extension FoodEntry {
    /// A food entry from nutrients for the amount eaten.
    static func from(name: String, _ n: Nutrients, grams: Double?, source: String, barcode: String? = nil, at: Date = .now) -> FoodEntry {
        var e = FoodEntry(time: ISO8601.string(at), name: name, kcal: (n["kcal"] ?? 0).rounded(), protein: n["protein"], carbs: n["carbs"], fat: n["fat"], source: source, barcode: barcode, grams: grams, meal: FoodStore.meal(for: at))
        e.fibre = n["fibre"]; e.sugars = n["sugars"]; e.satFat = n["satFat"]; e.salt = n["salt"]
        e.potassium = n["potassium"]; e.calcium = n["calcium"]; e.iron = n["iron"]; e.magnesium = n["magnesium"]; e.zinc = n["zinc"]
        e.vitA = n["vitA"]; e.vitC = n["vitC"]; e.vitD = n["vitD"]; e.b12 = n["b12"]; e.folate = n["folate"]
        return e
    }
}

func scaled(_ per100: Nutrients, grams: Double) -> Nutrients { per100.mapValues { ($0 * grams / 100 * 100).rounded() / 100 } }
