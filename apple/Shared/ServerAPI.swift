import Foundation
import Security

/// Optional link to your own fitness server (fitness.russellbridge.co.uk). Everything core works
/// without it; with it, food and journal entries sync with the web app, and the Home Assistant
/// sensors, goals and weekly AI review show up on the phone.
enum Settings {
    static let defaultServer = "https://fitness.russellbridge.co.uk"
    static var server: String {
        get { UserDefaults.standard.string(forKey: "server") ?? defaultServer }
        set { UserDefaults.standard.set(newValue, forKey: "server") }
    }
    static var appKey: String {
        get { Keychain.get("appKey") ?? "" }
        set { Keychain.set("appKey", newValue) }
    }
    static var birthYear: Int? {
        get { let v = UserDefaults.standard.integer(forKey: "birthYear"); return v > 0 ? v : nil }
        set { UserDefaults.standard.set(newValue ?? 0, forKey: "birthYear") }
    }
    static var calorieTarget: Double {
        get { let v = UserDefaults.standard.double(forKey: "kcalTarget"); return v > 0 ? v : 2300 }
        set { UserDefaults.standard.set(newValue, forKey: "kcalTarget") }
    }
    static var proteinTarget: Double {
        get { let v = UserDefaults.standard.double(forKey: "proteinTarget"); return v > 0 ? v : 140 }
        set { UserDefaults.standard.set(newValue, forKey: "proteinTarget") }
    }
    static var connected: Bool { !appKey.isEmpty && URL(string: server) != nil }
}

enum Keychain {
    static func set(_ key: String, _ value: String) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: key]
        SecItemDelete(q as CFDictionary)
        guard !value.isEmpty else { return }
        var add = q; add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }
    static func get(_ key: String) -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: key, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
}

struct APIError: LocalizedError { var message: String; var errorDescription: String? { message } }

// MARK: Shapes shared with the web app (see src/api.ts)

struct FoodEntry: Codable, Identifiable, Hashable {
    var id: String { time }
    var time: String
    var name: String
    var kcal: Double
    var protein: Double?
    var carbs: Double?
    var fat: Double?
    var source: String?
    var barcode: String?
    var grams: Double?
    var meal: String?
    var processedScore: Int?
    // Extra nutrients from food search, saved meals and recipes (same names as the web app).
    var fibre, sugars, satFat, salt, potassium, calcium, iron, magnesium, zinc, vitA, vitC, vitD, b12, folate: Double?
    var mealId: String?
    var servings: Double?
    var date: Date { ISO8601.parse(time) ?? .now }
}

struct HabitEntry: Codable, Identifiable, Hashable {
    var id: String { time }
    var time: String
    var kind: String          // water (ml), caffeine (mg), alcohol (units)
    var amount: Double
}

struct MoodEntry: Codable, Hashable { var time: String; var mood: Int?; var stress: Int?; var energy: Int?; var note: String? }

struct HassSensor: Codable, Identifiable, Hashable { var id: String; var name: String; var source: String; var state: String; var unit: String; var updated: String }

struct ServerGoal: Codable, Identifiable, Hashable {
    struct Progress: Codable, Hashable { var current: Double; var pct: Double }
    var id: String; var type: String; var target: Double; var label: String?; var unit: String?; var period: String?; var progress: Progress?
}
struct AiReview: Codable, Hashable { var headline: String; var summary: String; var wins: [String]; var watch: [String]; var nextWeek: [String] }
struct Suggestion: Codable, Hashable { var level: String; var title: String; var text: String }
struct ServerInsights: Codable {
    struct Readiness: Codable { var score: Double?; var suggestion: Suggestion }
    var readiness: Readiness
    var goals: [ServerGoal]
    var calorieTarget: Double?
    var ai: AiReview?
    var aiConfigured: Bool
}
struct MealEstimate: Codable { struct Item: Codable, Hashable { var name: String; var portion: String; var kcal: Double; var protein: Double; var carbs: Double; var fat: Double }; var items: [Item]; var confidence: String; var note: String }
struct LabelRead: Codable {
    struct Per100: Codable { var kcal, fat, satFat, sugars, salt, fibre, protein, carbs: Double? }
    var name: String; var ingredients: String; var per100: Per100; var note: String
}

enum ISO8601 {
    static let f: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    static let plain = ISO8601DateFormatter()
    static func string(_ d: Date) -> String { f.string(from: d) }
    static func parse(_ s: String) -> Date? { f.date(from: s) ?? plain.date(from: s) }
}

enum ServerAPI {
    static func request<T: Decodable>(_ path: String, method: String = "GET", body: Encodable? = nil, timeout: TimeInterval = 20) async throws -> T {
        guard Settings.connected, let url = URL(string: Settings.server + path) else { throw APIError(message: "Add your server address and app key in Settings.") }
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue(Settings.appKey, forHTTPHeaderField: "X-App-Key")
        if let body { req.setValue("application/json", forHTTPHeaderField: "Content-Type"); req.httpBody = try JSONEncoder().encode(body) }
        let (data, res) = try await URLSession.shared.data(for: req)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw APIError(message: msg ?? "Server error \(status)")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
    struct OK: Decodable {}

    static func foodLog(days: Int = 30) async throws -> [FoodEntry] { (try await request("/api/log/food?days=\(days)") as Entries<FoodEntry>).entries }
    static func addFood(_ e: FoodEntry) async throws { let _: OK = try await request("/api/log/food", method: "POST", body: e) }
    static func deleteFood(_ e: FoodEntry) async throws { let _: OK = try await request("/api/log/food?time=\(e.time.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")", method: "DELETE") }
    static func habits(days: Int = 30) async throws -> [HabitEntry] { (try await request("/api/log/habit?days=\(days)") as Entries<HabitEntry>).entries }
    static func addHabit(_ e: HabitEntry) async throws { let _: OK = try await request("/api/log/habit", method: "POST", body: e) }
    static func addMood(_ e: MoodEntry) async throws { let _: OK = try await request("/api/log/mood", method: "POST", body: e) }
    static func insights() async throws -> ServerInsights { try await request("/api/insights") }
    static func generateReview() async throws -> AiReview? { (try await request("/api/insights/ai", method: "POST", timeout: 120) as AiWrap).ai }
    static func hassSensors() async throws -> [HassSensor] { (try await request("/api/hass/states") as Sensors).sensors }
    static func readLabel(jpegBase64: String) async throws -> LabelRead { try await request("/api/food/label", method: "POST", body: Photo(image: jpegBase64, mediaType: "image/jpeg"), timeout: 120) }
    static func estimateMeal(jpegBase64: String, hint: String) async throws -> MealEstimate { try await request("/api/food/photo", method: "POST", body: Photo(image: jpegBase64, mediaType: "image/jpeg", hint: hint), timeout: 120) }

    private struct Entries<T: Decodable>: Decodable { var entries: [T] }
    private struct AiWrap: Decodable { var ai: AiReview? }
    private struct Sensors: Decodable { var sensors: [HassSensor] }
    private struct Photo: Encodable { var image: String; var mediaType: String; var hint: String? = nil }
}
