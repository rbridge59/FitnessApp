import SwiftUI
import UIKit

/// Processed check: scan a barcode (or photograph a label) and see how processed the food is.
struct CheckView: View {
    @State private var history = ScanHistory.shared
    @State private var scanning = false
    @State private var photo = false
    @State private var busy = false
    @State private var error = ""
    @State private var result: ProductInfo?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("How processed is it?").font(.title3.bold())
                        Text("Scan a barcode to get a 0-100 score from the NOVA group, additives of concern, ultra-processing markers and UK traffic lights.")
                            .font(.subheadline).foregroundStyle(Theme.dim)
                        Button { scanning = true } label: {
                            Label("Scan barcode", systemImage: "barcode.viewfinder").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 12)
                        }
                        .buttonStyle(.borderedProminent)
                        Button { photo = true } label: {
                            Label("No barcode? Photograph the label", systemImage: "camera").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        if busy { ProgressView().frame(maxWidth: .infinity) }
                        if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(.orange) }
                    }
                }
                if !history.items.isEmpty {
                    Card(title: "Recent checks") {
                        ForEach(history.items.prefix(25)) { i in
                            Button { result = i.product } label: {
                                HStack {
                                    ScoreBadge(score: i.score).frame(width: 40, height: 40)
                                    VStack(alignment: .leading) {
                                        Text(i.product.name).font(.subheadline).lineLimit(1)
                                        Text(i.band).font(.caption).foregroundStyle(Theme.dim)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").foregroundStyle(Theme.dim)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                Text("A guide built from public rules, not medical advice.").font(.caption2).foregroundStyle(Theme.dim)
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Processed check")
        .sheet(isPresented: $scanning) { ScanSheet { code in Task { await lookup(code) } } }
        .sheet(isPresented: $photo) { CameraPicker { img in Task { await readLabel(img) } }.ignoresSafeArea() }
        .navigationDestination(item: $result) { p in ProductResultView(product: p) }
    }

    private func lookup(_ code: String) async {
        busy = true; error = ""; defer { busy = false }
        do {
            if let p = try await OpenFoodFacts.lookup(code) { result = p }
            else { error = "Barcode \(code) isn't in Open Food Facts yet. Try photographing the label." }
        } catch { self.error = "Couldn't reach Open Food Facts: \(error.localizedDescription)" }
    }

    private func readLabel(_ img: UIImage) async {
        guard let b64 = img.uploadBase64() else { return }
        busy = true; error = ""; defer { busy = false }
        do {
            let r = try await ServerAPI.readLabel(jpegBase64: b64)
            result = ProductInfo(code: nil, name: r.name, image: nil, nova: nil, additives: [], ingredients: r.ingredients,
                                 per100: Nutri(kcal: r.per100.kcal, fat: r.per100.fat, satFat: r.per100.satFat, sugars: r.per100.sugars, salt: r.per100.salt,
                                               fibre: r.per100.fibre, protein: r.per100.protein, carbs: r.per100.carbs),
                                 source: "label")
        } catch { self.error = error.localizedDescription }
    }
}

struct ScoreBadge: View {
    var score: Int
    var body: some View {
        ZStack {
            Circle().fill(Self.colour(score).opacity(0.2))
            Text("\(score)").font(.system(.subheadline, design: .rounded).bold()).foregroundStyle(Self.colour(score))
        }
    }
    static func colour(_ s: Int) -> Color {
        s >= 80 ? Theme.recovery : s >= 60 ? Color(red: 0.6, green: 0.85, blue: 0.3) : s >= 40 ? Theme.stress : Color(red: 1, green: 0.33, blue: 0.33)
    }
}

struct ProductResultView: View {
    var product: ProductInfo
    @State private var swaps: [ProductInfo] = []
    @State private var open: String?
    @State private var grams: Double = 100
    @State private var added = ""
    @State private var showSwap: ProductInfo?

    var body: some View {
        let v = Processing.assess(product)
        ScrollView {
            VStack(spacing: 14) {
                Card {
                    HStack(spacing: 16) {
                        ScoreRing(value: Double(v.score), colour: ScoreBadge.colour(v.score), lineWidth: 10, caption: v.band).frame(width: 110, height: 110)
                        VStack(alignment: .leading, spacing: 6) {
                            if let img = product.image, let url = URL(string: img) {
                                AsyncImage(url: url) { $0.resizable().scaledToFit() } placeholder: { Color.clear }.frame(height: 50)
                            }
                            Text(product.name).font(.headline)
                            Text("NOVA \(v.nova)\(v.novaGuessed ? " (estimated)" : "") · \(v.novaText)").font(.caption).foregroundStyle(Theme.dim)
                        }
                    }
                }
                if !v.lights.isEmpty {
                    Card(title: "Per 100 g") {
                        HStack {
                            ForEach(v.lights) { l in
                                VStack(spacing: 4) {
                                    Text(l.label).font(.caption2)
                                    Text("\(l.value.r1) g").font(.caption.bold())
                                }
                                .frame(maxWidth: .infinity).padding(.vertical, 8)
                                .background(RoundedRectangle(cornerRadius: 10).fill(lightColour(l.light).opacity(0.25)))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(lightColour(l.light), lineWidth: 1))
                            }
                        }
                    }
                }
                Card(title: "What's in it", trailing: v.flags.isEmpty ? "Nothing flagged" : "\(v.flags.count) flags") {
                    ForEach(v.flags) { f in
                        Button { open = open == f.key ? nil : f.key } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Circle().fill(f.level == .high ? Color.red : f.level == .medium ? Theme.stress : Theme.dim).frame(width: 8, height: 8)
                                    Text(f.label).font(.subheadline)
                                    Spacer()
                                    Image(systemName: open == f.key ? "chevron.up" : "chevron.down").font(.caption).foregroundStyle(Theme.dim)
                                }
                                if open == f.key { Text(f.why).font(.caption).foregroundStyle(Theme.dim) }
                            }
                        }
                        .buttonStyle(.plain)
                    }
                    ForEach(v.positives, id: \.self) { p in Label(p, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundStyle(Theme.recovery) }
                }
                Card(title: "Add to food log") {
                    if let kcal = product.per100.kcal {
                        Stepper("\(Int(grams)) g · \(Int((kcal * grams / 100).rounded())) kcal", value: $grams, in: 5...1000, step: 5)
                        HStack {
                            if let sv = product.servingG { Button("1 serving (\(Int(sv)) g)") { grams = sv }.buttonStyle(.bordered) }
                            Spacer()
                            Button("Add") { Task { await add(kcal: kcal, score: v.score) } }.buttonStyle(.borderedProminent)
                        }
                        if !added.isEmpty { Text(added).font(.caption).foregroundStyle(Theme.recovery) }
                    } else {
                        Text("No calorie information for this product.").font(.footnote).foregroundStyle(Theme.dim)
                    }
                }
                if !swaps.isEmpty {
                    Card(title: "Better swaps") {
                        ForEach(swaps) { s in
                            Button { showSwap = s } label: {
                                HStack { ScoreBadge(score: Processing.assess(s).score).frame(width: 36, height: 36); Text(s.name).font(.subheadline).lineLimit(2); Spacer() }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                if !product.ingredients.isEmpty {
                    Card(title: "Ingredients") { Text(product.ingredients).font(.caption).foregroundStyle(Theme.dim) }
                }
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Result")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(item: $showSwap) { p in ProductResultView(product: p) }
        .task {
            ScanHistory.shared.add(product, v); PhoneLink.shared.push()
            if let g = product.servingG { grams = g }
            swaps = await OpenFoodFacts.alternatives(for: product, mine: v).map { $0.0 }
        }
    }

    private func lightColour(_ l: TrafficLight.Light) -> Color { switch l { case .green: Theme.recovery; case .amber: Theme.stress; case .red: .red } }

    private func add(kcal: Double, score: Int) async {
        let k = grams / 100, now = Date.now
        let e = FoodEntry(time: ISO8601.string(now), name: product.name, kcal: (kcal * k).rounded(),
                          protein: product.per100.protein.map { ($0 * k * 10).rounded() / 10 }, carbs: product.per100.carbs.map { ($0 * k * 10).rounded() / 10 },
                          fat: product.per100.fat.map { ($0 * k * 10).rounded() / 10 }, source: product.source == "label" ? "manual" : "barcode",
                          barcode: product.code, grams: grams, meal: FoodStore.meal(for: now), processedScore: score)
        await FoodStore.shared.add(e)
        added = FoodStore.shared.message
    }
}
