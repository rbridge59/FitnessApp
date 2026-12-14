import Foundation

// "How processed is it?" scoring. A straight port of src/scan/processing.ts so the phone,
// watch and web give the same answer. Keep the two in step when the rules change.

struct Nutri: Codable, Hashable {
    var kcal: Double?; var fat: Double?; var satFat: Double?; var sugars: Double?; var salt: Double?
    var fibre: Double?; var protein: Double?; var carbs: Double?
}

struct ProductInfo: Codable, Hashable, Identifiable {
    var id: String { code ?? name }
    var code: String?
    var name: String
    var image: String?
    var nova: Int?
    var additives: [String]
    var ingredients: String
    var per100: Nutri
    var categories: [String] = []
    var servingG: Double?
    var source: String = "barcode"
}

struct Flag: Hashable, Identifiable {
    enum Level: Int { case high = 0, medium = 1, info = 2 }
    var id: String { key }
    var key: String; var label: String; var level: Level; var why: String
}

struct TrafficLight: Hashable, Identifiable {
    enum Light { case green, amber, red }
    var id: String { key }
    var key: String; var label: String; var value: Double; var light: Light
}

struct Verdict: Hashable {
    var score: Int
    var band: String
    var nova: Int
    var novaGuessed: Bool
    var novaText: String
    var flags: [Flag]
    var lights: [TrafficLight]
    var positives: [String]
}

enum Processing {
    static let novaText = [1: "Unprocessed or minimally processed", 2: "Processed culinary ingredient", 3: "Processed food", 4: "Ultra-processed food"]

    static let additives: [String: (String, Flag.Level, String)] = [
        "e102": ("Tartrazine (E102)", .high, "Artificial colour linked to hyperactivity in some children; UK products carry a warning."),
        "e104": ("Quinoline yellow (E104)", .high, "Artificial colour with a hyperactivity warning in the UK."),
        "e110": ("Sunset yellow (E110)", .high, "Artificial colour with a hyperactivity warning in the UK."),
        "e122": ("Carmoisine (E122)", .high, "Artificial colour with a hyperactivity warning in the UK."),
        "e124": ("Ponceau 4R (E124)", .high, "Artificial colour with a hyperactivity warning in the UK."),
        "e129": ("Allura red (E129)", .high, "Artificial colour with a hyperactivity warning in the UK."),
        "e150d": ("Sulphite ammonia caramel (E150d)", .medium, "Industrial caramel colour, common in colas."),
        "e171": ("Titanium dioxide (E171)", .high, "Whitening agent banned in food in the EU since 2022."),
        "e249": ("Potassium nitrite (E249)", .high, "Curing salt; processed meats made with nitrites are linked to bowel cancer."),
        "e250": ("Sodium nitrite (E250)", .high, "Curing salt; processed meats made with nitrites are linked to bowel cancer."),
        "e251": ("Sodium nitrate (E251)", .high, "Curing salt used in processed meats."),
        "e252": ("Potassium nitrate (E252)", .high, "Curing salt used in processed meats."),
        "e320": ("BHA (E320)", .high, "Synthetic antioxidant preservative under review for safety."),
        "e321": ("BHT (E321)", .medium, "Synthetic antioxidant preservative."),
        "e407": ("Carrageenan (E407)", .medium, "Seaweed thickener; some studies suggest gut irritation."),
        "e433": ("Polysorbate 80 (E433)", .medium, "Emulsifier; animal studies suggest it can disturb gut bacteria."),
        "e466": ("Carboxymethyl cellulose (E466)", .medium, "Emulsifier/thickener; early studies suggest gut effects."),
        "e471": ("Mono- and diglycerides (E471)", .medium, "Very common emulsifier and a typical sign of ultra-processing."),
        "e472e": ("DATEM (E472e)", .medium, "Emulsifier common in industrial bread."),
        "e481": ("Sodium stearoyl lactylate (E481)", .medium, "Emulsifier common in industrial bread and cakes."),
        "e621": ("MSG (E621)", .info, "Flavour enhancer. Safe in normal amounts, but a sign of a highly formulated food."),
        "e950": ("Acesulfame K (E950)", .medium, "Artificial sweetener."),
        "e951": ("Aspartame (E951)", .medium, "Artificial sweetener; classed as \"possibly carcinogenic\" by IARC in 2023 (normal intakes are within safe limits)."),
        "e952": ("Cyclamate (E952)", .medium, "Artificial sweetener."),
        "e954": ("Saccharin (E954)", .medium, "Artificial sweetener."),
        "e955": ("Sucralose (E955)", .medium, "Artificial sweetener."),
        "e960": ("Steviol glycosides (E960)", .info, "Sweetener from the stevia plant, heavily refined."),
        "e1442": ("Modified starch (E1442)", .info, "Industrially modified starch, a marker of ultra-processing."),
    ]

    static let markers: [(String, String, Flag.Level, String)] = [
        ("glucose[- ]fructose syrup|high[- ]fructose|corn syrup|invert sugar|isoglucose", "Industrial sugar syrup", .medium, "Refined syrups are typical of ultra-processed foods."),
        ("maltodextrin|dextrose", "Maltodextrin or dextrose", .info, "Refined starch sugars used as fillers and sweeteners."),
        ("hydrogenated", "Hydrogenated fat", .high, "Can contain trans fats, which raise heart disease risk."),
        ("palm (oil|fat)", "Palm oil", .info, "High in saturated fat; often used in ultra-processed foods."),
        ("flavouring|flavoring|natural flavou?r", "Flavourings", .info, "Added flavourings are a common sign of ultra-processing."),
        ("protein isolate|hydroly[sz]ed|soy protein concentrate", "Protein isolate or hydrolysate", .info, "Industrially extracted protein, a NOVA 4 marker."),
        ("emulsifier", "Emulsifiers", .info, "Emulsifiers are typical of ultra-processed foods."),
        ("sweetener", "Sweeteners", .info, "Added sweeteners are a NOVA 4 marker."),
        ("(rapeseed|sunflower|soya?bean|corn|cottonseed) oil", "Refined seed oil", .info, "Fine in moderation; refined oils are common in processed foods."),
    ]

    /// UK FSA front-of-pack thresholds per 100 g (foods).
    static let fsa: [(KeyPath<Nutri, Double?>, String, String, Double, Double)] = [
        (\.fat, "fat", "Fat", 3, 17.5), (\.satFat, "satFat", "Saturates", 1.5, 5), (\.sugars, "sugars", "Sugars", 5, 22.5), (\.salt, "salt", "Salt", 0.3, 1.5),
    ]

    static func matches(_ pattern: String, _ text: String) -> Bool {
        text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }

    static func normaliseAdditive(_ tag: String) -> String {
        var t = tag.lowercased()
        if let r = t.range(of: "^[a-z]{2}:", options: .regularExpression) { t.removeSubrange(r) }
        return String(t.split(separator: "-").first ?? Substring(t))
    }

    static func additivesInText(_ text: String) -> [String] {
        guard let re = try? NSRegularExpression(pattern: "\\be\\s?(\\d{3,4}[a-f]?)\\b", options: .caseInsensitive) else { return [] }
        let ns = text as NSString
        var seen: [String] = []
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let code = "e" + ns.substring(with: m.range(at: 1)).lowercased()
            if !seen.contains(code) { seen.append(code) }
        }
        return seen
    }

    static func assess(_ p: ProductInfo) -> Verdict {
        var adds: [String] = []
        for a in p.additives.map(normaliseAdditive) + additivesInText(p.ingredients) where !adds.contains(a) { adds.append(a) }
        var flags: [Flag] = []
        for a in adds {
            if let k = additives[a] { flags.append(Flag(key: a, label: k.0, level: k.1, why: k.2)) }
            else if matches("^e(338|339|340|341|343|450|451|452)", a) { flags.append(Flag(key: a, label: "Phosphate (\(a.uppercased()))", level: .medium, why: "Added phosphates are absorbed easily; high intakes are a concern for kidneys and heart.")) }
            else if matches("^e14\\d\\d", a) { flags.append(Flag(key: a, label: "Modified starch (\(a.uppercased()))", level: .info, why: "Industrially modified starch, a marker of ultra-processing.")) }
            else if matches("^e1\\d\\d", a) { flags.append(Flag(key: a, label: "Added colour (\(a.uppercased()))", level: .info, why: "Added colouring.")) }
        }
        let hits = markers.filter { matches($0.0, p.ingredients) }
        for h in hits where !flags.contains(where: { $0.label == h.1 }) { flags.append(Flag(key: h.1, label: h.1, level: h.2, why: h.3)) }

        var nova = (p.nova ?? 0) >= 1 && (p.nova ?? 0) <= 4 ? p.nova! : 0
        let guessed = nova == 0
        if guessed {
            let ultra = !hits.isEmpty || flags.contains { $0.level != .info }
            let count = p.ingredients.split(whereSeparator: { $0 == "," || $0 == ";" }).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.count
            nova = ultra || adds.count >= 3 ? 4 : (!adds.isEmpty || count > 1 ? 3 : 1)
        }

        let lights: [TrafficLight] = fsa.compactMap { kp, key, label, low, high in
            guard let v = p.per100[keyPath: kp] else { return nil }
            return TrafficLight(key: key, label: label, value: v, light: v > high ? .red : v > low ? .amber : .green)
        }

        var score = 100.0
        let novaPenalty: [Int: Double] = [1: 0, 2: 5, 3: 15, 4: 35]
        score -= novaPenalty[nova] ?? 0
        score -= min(30.0, flags.reduce(0.0) { $0 + ($1.level == .high ? 12.0 : $1.level == .medium ? 6.0 : 2.0) })
        for l in lights { score -= l.light == .red ? 8 : l.light == .amber ? 3 : 0 }
        var positives: [String] = []
        let fibre = p.per100.fibre ?? 0
        if fibre >= 6 { score += 5; positives.append("High in fibre") } else if fibre >= 3 { score += 2; positives.append("Source of fibre") }
        if (p.per100.protein ?? 0) >= 12 { score += 3; positives.append("Good source of protein") }
        if nova <= 2 { positives.append("Little or no processing") }
        if !flags.contains(where: { $0.level != .info }) && nova <= 3 { positives.append("No additives of concern") }
        let s = Int(max(0, min(100, score.rounded())))
        let band = s >= 80 ? "Great" : s >= 60 ? "Good" : s >= 40 ? "Limit" : "Avoid often"
        flags.sort { $0.level.rawValue < $1.level.rawValue }
        return Verdict(score: s, band: band, nova: nova, novaGuessed: guessed, novaText: novaText[nova] ?? "", flags: flags, lights: lights, positives: positives)
    }
}
