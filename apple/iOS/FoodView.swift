import SwiftUI
import UIKit

struct FoodView: View {
    @State private var store = FoodStore.shared
    @State private var day = Date.now
    @State private var scanning = false
    @State private var photo = false
    @State private var manual = false
    @State private var searching = false
    @State private var savedMeals = false
    @State private var features = Features.shared
    @State private var product: ProductInfo?
    @State private var estimate: EstimateBox?
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        let t = store.totals(day)
        let target = Settings.calorieTarget
        List {
            Section {
                HStack(spacing: 18) {
                    ScoreRing(value: min(100, t.kcal / target * 100), colour: Theme.nutrition, lineWidth: 11, label: t.kcal.r0, caption: "of \(target.r0) kcal")
                        .frame(width: 120, height: 120)
                    VStack(alignment: .leading, spacing: 10) {
                        macro("Protein", t.protein, Settings.proteinTarget, Theme.protein)
                        macro("Carbs", t.carbs, target * 0.45 / 4, Theme.carbs)
                        macro("Fat", t.fat, target * 0.3 / 9, Theme.fat)
                    }
                }
                .padding(.vertical, 6)
                processedSummary
            }
            Section {
                HStack(spacing: 8) {
                    action("Scan", "barcode.viewfinder") { scanning = true }
                    action("Photo", "camera.fill") { photo = true }
                    action("Type", "square.and.pencil") { manual = true }
                }
                .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                HStack(spacing: 8) {
                    action("Search", "magnifyingglass") { searching = true }
                    if features.isOn("recipes") { action("Meals", "book.fill") { savedMeals = true } }
                }
                .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                if busy { ProgressView("Reading your photo…") }
                if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(.orange) }
                if !store.message.isEmpty { Text(store.message).font(.footnote).foregroundStyle(Theme.dim) }
            }
            ForEach(FoodStore.meals, id: \.self) { meal in
                let items = store.on(day).filter { ($0.meal ?? FoodStore.meal(for: $0.date)) == meal }
                if !items.isEmpty {
                    Section("\(meal) · \(items.reduce(0) { $0 + $1.kcal }.r0) kcal") {
                        ForEach(items) { e in row(e) }
                            .onDelete { idx in for i in idx { let e = items[i]; Task { await store.remove(e) } } }
                    }
                }
            }
            if Calendar.current.isDateInToday(day), !store.recents.isEmpty {
                Section("Quick add") {
                    ForEach(store.recents) { e in
                        Button { Task { await store.add(copy(e)) } } label: {
                            HStack { Text(e.name).lineLimit(1); Spacer(); Text("\(e.kcal.r0) kcal").foregroundStyle(Theme.dim); Image(systemName: "plus.circle.fill").foregroundStyle(Theme.energy) }
                        }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle(Calendar.current.isDateInToday(day) ? "Food today" : day.formatted(.dateTime.weekday(.wide).day().month()))
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { shift(-1) } label: { Image(systemName: "chevron.left") }
                Button { shift(1) } label: { Image(systemName: "chevron.right") }.disabled(Calendar.current.isDateInToday(day))
            }
        }
        .refreshable { await store.sync() }
        .sheet(isPresented: $scanning) { ScanSheet { code in Task { await lookup(code) } } }
        .sheet(isPresented: $photo) { CameraPicker { img in Task { await estimateMeal(img) } }.ignoresSafeArea() }
        .sheet(isPresented: $manual) { ManualFood { e in Task { await store.add(e) } } }
        .sheet(isPresented: $searching) { FoodSearchSheet { e in Task { await store.add(copySearch(e)) } } }
        .sheet(isPresented: $savedMeals, onDismiss: { Task { await store.sync() } }) { SavedMealsSheet() }
        .sheet(item: $estimate) { box in
            MealReview(estimate: box.estimate) { items in Task { for i in items { await store.add(entry(i)) } } }
        }
        .navigationDestination(item: $product) { p in ProductResultView(product: p) }
    }

    private var processedSummary: some View {
        let scored = store.on(day).compactMap(\.processedScore)
        return Group {
            if !scored.isEmpty {
                HStack {
                    Image(systemName: "leaf.fill").foregroundStyle(Theme.recovery)
                    Text("Average processed score \(scored.reduce(0, +) / scored.count) across \(scored.count) scanned items").font(.caption)
                }
            }
        }
    }

    private func row(_ e: FoodEntry) -> some View {
        HStack {
            if let s = e.processedScore { ScoreBadge(score: s).frame(width: 30, height: 30) }
            VStack(alignment: .leading) {
                Text(e.name).lineLimit(1)
                Text([e.grams.map { "\(Int($0)) g" }, e.protein.map { "P \($0.r0)" }, e.carbs.map { "C \($0.r0)" }, e.fat.map { "F \($0.r0)" }].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(Theme.dim)
            }
            Spacer()
            Text("\(e.kcal.r0)").monospacedDigit()
        }
    }

    private func action(_ title: String, _ icon: String, _ go: @escaping () -> Void) -> some View {
        Button(action: go) {
            VStack(spacing: 6) { Image(systemName: icon).font(.title3); Text(title).font(.caption) }
                .frame(maxWidth: .infinity).padding(.vertical, 14)
                .background(RoundedRectangle(cornerRadius: 16).fill(Theme.card))
        }
        .buttonStyle(.plain)
    }

    private func macro(_ label: String, _ v: Double, _ target: Double, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack { Text(label).font(.caption); Spacer(); Text("\(v.r0) / \(target.r0) g").font(.caption2).foregroundStyle(Theme.dim) }
            Bar(fraction: v / max(1, target), colour: c, height: 6)
        }
    }

    private func shift(_ d: Int) { if let n = Calendar.current.date(byAdding: .day, value: d, to: day), n <= .now { day = n } }

    private func when() -> Date {
        if Calendar.current.isDateInToday(day) { return .now }
        return Calendar.current.date(bySettingHour: 12, minute: 0, second: 0, of: day) ?? day
    }

    private func copy(_ e: FoodEntry) -> FoodEntry {
        var c = e; let w = when(); c.time = ISO8601.string(w); c.meal = FoodStore.meal(for: w); return c
    }

    /// Search results are logged on the day you're looking at.
    private func copySearch(_ e: FoodEntry) -> FoodEntry { var c = e; let w = when(); c.time = ISO8601.string(w); c.meal = FoodStore.meal(for: w); return c }

    private func entry(_ i: MealEstimate.Item) -> FoodEntry {
        let w = when()
        return FoodEntry(time: ISO8601.string(w.addingTimeInterval(Double.random(in: 0..<1))), name: "\(i.name) (\(i.portion))", kcal: i.kcal.rounded(), protein: i.protein, carbs: i.carbs, fat: i.fat, source: "photo", meal: FoodStore.meal(for: w))
    }

    private func lookup(_ code: String) async {
        do { if let p = try await OpenFoodFacts.lookup(code) { product = p } else { error = "Barcode \(code) not found. Try a photo or type it in." } }
        catch { self.error = error.localizedDescription }
    }

    private func estimateMeal(_ img: UIImage) async {
        guard let b64 = img.uploadBase64() else { return }
        busy = true; error = ""; defer { busy = false }
        do { let e = try await ServerAPI.estimateMeal(jpegBase64: b64, hint: ""); estimate = EstimateBox(estimate: e) } catch { self.error = error.localizedDescription }
    }
}

struct EstimateBox: Identifiable { let id = UUID(); var estimate: MealEstimate }

struct MealReview: View {
    var estimate: MealEstimate
    var onAdd: ([MealEstimate.Item]) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var chosen: Set<String> = []
    var body: some View {
        NavigationStack {
            List {
                Section { Text(estimate.note).font(.footnote).foregroundStyle(Theme.dim) } header: { Text("Confidence: \(estimate.confidence)") }
                ForEach(estimate.items, id: \.name) { i in
                    Button { if chosen.contains(i.name) { chosen.remove(i.name) } else { chosen.insert(i.name) } } label: {
                        HStack {
                            Image(systemName: chosen.contains(i.name) ? "checkmark.circle.fill" : "circle").foregroundStyle(Theme.energy)
                            VStack(alignment: .leading) { Text(i.name); Text("\(i.portion) · P \(i.protein.r0) C \(i.carbs.r0) F \(i.fat.r0)").font(.caption).foregroundStyle(Theme.dim) }
                            Spacer(); Text("\(i.kcal.r0) kcal")
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            .navigationTitle("Meal estimate")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Add") { onAdd(estimate.items.filter { chosen.contains($0.name) }); dismiss() }.disabled(chosen.isEmpty) }
            }
            .onAppear { chosen = Set(estimate.items.map(\.name)) }
        }
    }
}

struct ManualFood: View {
    var onAdd: (FoodEntry) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var kcal = ""
    @State private var protein = ""
    @State private var carbs = ""
    @State private var fat = ""
    var body: some View {
        NavigationStack {
            Form {
                TextField("What did you eat?", text: $name)
                TextField("Calories (kcal)", text: $kcal).keyboardType(.numberPad)
                Section("Optional, grams") {
                    TextField("Protein", text: $protein).keyboardType(.decimalPad)
                    TextField("Carbs", text: $carbs).keyboardType(.decimalPad)
                    TextField("Fat", text: $fat).keyboardType(.decimalPad)
                }
            }
            .navigationTitle("Type it in")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        let now = Date.now
                        onAdd(FoodEntry(time: ISO8601.string(now), name: name, kcal: Double(kcal) ?? 0, protein: Double(protein), carbs: Double(carbs), fat: Double(fat), source: "manual", meal: FoodStore.meal(for: now)))
                        dismiss()
                    }
                    .disabled(name.isEmpty || Double(kcal) == nil)
                }
            }
        }
    }
}
