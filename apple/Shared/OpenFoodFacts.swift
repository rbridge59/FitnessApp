import Foundation

/// Open Food Facts lookups (free, open database, no key needed).
enum OpenFoodFacts {
    static let fields = "code,product_name,brands,nova_group,additives_tags,ingredients_text,ingredients_text_en,nutriments,image_front_small_url,categories_tags,serving_quantity"
    static let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.httpAdditionalHeaders = ["User-Agent": "PulseApp/1.0 (personal use)"]
        c.timeoutIntervalForRequest = 15
        return URLSession(configuration: c)
    }()

    static func lookup(_ code: String) async throws -> ProductInfo? {
        let clean = code.filter(\.isNumber)
        guard !clean.isEmpty, let url = URL(string: "https://world.openfoodfacts.org/api/v2/product/\(clean).json?fields=\(fields)") else { return nil }
        let (data, _) = try await session.data(from: url)
        guard let j = try JSONSerialization.jsonObject(with: data) as? [String: Any], (j["status"] as? Int) == 1, let p = j["product"] as? [String: Any] else { return nil }
        return fromOff(clean, p)
    }

    /// Less-processed products from the same category sold in the UK, best first.
    static func alternatives(for p: ProductInfo, mine: Verdict, n: Int = 4) async -> [(ProductInfo, Verdict)] {
        let cats = p.categories.filter { $0.hasPrefix("en:") }
        for cat in cats.suffix(2).reversed() {
            var c = URLComponents(string: "https://world.openfoodfacts.org/api/v2/search")!
            c.queryItems = [.init(name: "categories_tags", value: cat), .init(name: "countries_tags", value: "en:united-kingdom"),
                            .init(name: "nova_groups", value: "1,2,3"), .init(name: "fields", value: fields),
                            .init(name: "page_size", value: "40"), .init(name: "sort_by", value: "unique_scans_n")]
            guard let url = c.url, let res = try? await session.data(from: url),
                  let j = try? JSONSerialization.jsonObject(with: res.0) as? [String: Any], let list = j["products"] as? [[String: Any]] else { continue }
            let better = list.compactMap { x -> (ProductInfo, Verdict)? in
                guard let code = x["code"] as? String, code != p.code, (x["product_name"] as? String)?.isEmpty == false else { return nil }
                let q = fromOff(code, x); return (q, Processing.assess(q))
            }
            .filter { $0.1.score > mine.score + 5 }
            .sorted { $0.1.score > $1.1.score }
            if !better.isEmpty { return Array(better.prefix(n)) }
        }
        return []
    }

    static func num(_ v: Any?) -> Double? {
        if let d = v as? Double { return d }
        if let i = v as? Int { return Double(i) }
        if let s = v as? String { return Double(s) }
        return nil
    }

    static func fromOff(_ code: String, _ prod: [String: Any]) -> ProductInfo {
        let n = prod["nutriments"] as? [String: Any] ?? [:]
        let kcal = num(n["energy-kcal_100g"]) ?? num(n["energy_100g"]).map { $0 / 4.184 }
        let brand = (prod["brands"] as? String)?.split(separator: ",").first.map(String.init)
        let name = [brand, prod["product_name"] as? String].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        return ProductInfo(
            code: code, name: name.isEmpty ? "Product \(code)" : name,
            image: prod["image_front_small_url"] as? String,
            nova: num(prod["nova_group"]).map { Int($0) },
            additives: prod["additives_tags"] as? [String] ?? [],
            ingredients: (prod["ingredients_text_en"] as? String) ?? (prod["ingredients_text"] as? String) ?? "",
            per100: Nutri(kcal: kcal, fat: num(n["fat_100g"]), satFat: num(n["saturated-fat_100g"]), sugars: num(n["sugars_100g"]),
                          salt: num(n["salt_100g"]), fibre: num(n["fiber_100g"]), protein: num(n["proteins_100g"]), carbs: num(n["carbohydrates_100g"])),
            categories: prod["categories_tags"] as? [String] ?? [],
            servingG: num(prod["serving_quantity"]))
    }
}
