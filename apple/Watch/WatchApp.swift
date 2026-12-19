import SwiftUI
import Charts
import WidgetKit

@main
struct PulseWatchApp: App {
    @Environment(\.scenePhase) private var phase
    init() { PhoneLink.shared.start(); SharedState.reloadWidgets = { WidgetCenter.shared.reloadAllTimelines() } }
    var body: some Scene {
        WindowGroup { WatchRoot() }
            .onChange(of: phase) { _, p in if p == .active { Task { await Features.shared.load(); await HealthModel.shared.refresh() } } }
    }
}

struct WatchRoot: View {
    @State private var model = HealthModel.shared
    @State private var outdoor = OutdoorRecorder.shared
    @State private var strength = StrengthSession.shared
    @State private var features = Features.shared
    var body: some View {
        if outdoor.state != .idle && outdoor.state != .starting {
            OutdoorLiveView()
        } else if strength.running {
            StrengthLiveView()
        } else if !model.authorised {
            VStack(spacing: 8) {
                Text("Pulse").font(.title3.bold())
                Text("Allow Apple Health to see recovery, strain and sleep.").font(.footnote).multilineTextAlignment(.center)
                Button("Allow") { Task { await model.authorise() } }.tint(Theme.energy)
            }
        } else {
            NavigationStack {
                TabView {
                    ScoresPage()
                    if features.isOn("outdoor") { OutdoorStartPage() }
                    if features.isOn("pt") { StrengthStartPage() }
                    EnergyPage()
                    if features.isOn("meds") { MedsWatchPage() }
                    if features.isOn("fasting") { FastingWatchPage() }
                    if features.isOn("food") { FoodPage() }
                    if features.isOn("scan") { CheckPage() }
                }
                .tabViewStyle(.verticalPage)
            }
            .task { if model.updated == nil { await model.refresh() } }
        }
    }
}

struct ScoresPage: View {
    @State private var model = HealthModel.shared
    var body: some View {
        let s = model.scores
        VStack(spacing: 6) {
            HStack(spacing: 4) {
                ring(s.strain, Theme.strain, "Strain")
                ring(s.recovery, Theme.recovery, "Recovery")
                ring(s.sleep, Theme.sleep, "Sleep")
            }
            if let n = model.night { Text("\(hoursMinutes(n.asleepH)) asleep").font(.footnote).foregroundStyle(Theme.dim) }
            Text(s.recovery.map { $0 >= 67 ? "Primed: target strain \(Int(s.strainTarget.lowerBound))-\(Int(s.strainTarget.upperBound))" : $0 >= 34 ? "Steady day" : "Take it easy today" } ?? "Wear your watch to bed")
                .font(.caption2).multilineTextAlignment(.center)
        }
        .containerBackground(Theme.recovery.gradient.opacity(0.25), for: .tabView)
        .navigationTitle("Today")
    }
    private func ring(_ v: Double?, _ c: Color, _ t: String) -> some View {
        VStack(spacing: 2) {
            ScoreRing(value: v ?? 0, colour: c, lineWidth: 5, label: v.map { "\(Int($0.rounded()))" } ?? "–").frame(width: 52, height: 52)
            Text(t).font(.system(size: 10)).foregroundStyle(Theme.dim)
        }
    }
}

struct EnergyPage: View {
    @State private var model = HealthModel.shared
    var body: some View {
        let s = model.scores
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label("\(s.energy.map { Int($0.rounded()) } ?? 0)%", systemImage: "bolt.fill").foregroundStyle(Theme.energy).font(.headline)
                Spacer()
                Text("Stress \(s.stress.map { $0 >= 67 ? "high" : $0 >= 34 ? "med" : "low" } ?? "–")").font(.caption).foregroundStyle(Theme.stress)
            }
            Chart(s.energyByHour.map { Vital.Point(date: $0.0, value: $0.1) }, id: \.date) { p in
                AreaMark(x: .value("t", p.date), y: .value("e", p.value)).foregroundStyle(Theme.energy.opacity(0.4).gradient)
            }
            .chartYScale(domain: 0...100).chartXAxis(.hidden)
            Text("Steps \(model.steps.r0) · \(model.activeKcal.r0) kcal").font(.caption2).foregroundStyle(Theme.dim)
        }
        .containerBackground(Theme.energy.gradient.opacity(0.2), for: .tabView)
        .navigationTitle("Energy")
    }
}

struct FoodPage: View {
    @State private var food = FoodStore.shared
    @State private var journal = JournalStore.shared
    var body: some View {
        let t = food.totals(.now)
        List {
            VStack(alignment: .leading) {
                Text("\(t.kcal.r0) / \(Settings.calorieTarget.r0) kcal").font(.headline)
                Bar(fraction: t.kcal / Settings.calorieTarget, colour: Theme.nutrition, height: 6)
                Text("Protein \(t.protein.r0) g").font(.caption2).foregroundStyle(Theme.dim)
            }
            Button { Task { await journal.log("water", amount: 250) } } label: {
                Label("Water +250 ml (\(journal.day(.now).water.r0))", systemImage: "drop.fill")
            }
            Section("Quick add") {
                if food.recents.isEmpty { Text("Foods you log on your iPhone appear here.").font(.footnote) }
                ForEach(food.recents) { e in
                    Button {
                        var c = e; c.time = ISO8601.string(.now); c.meal = FoodStore.meal(for: .now)
                        Task { await food.add(c) }
                    } label: {
                        VStack(alignment: .leading) { Text(e.name).lineLimit(2); Text("\(e.kcal.r0) kcal").font(.caption2).foregroundStyle(Theme.dim) }
                    }
                }
            }
        }
        .containerBackground(Theme.nutrition.gradient.opacity(0.2), for: .tabView)
        .navigationTitle("Food")
        .task { await food.sync() }
    }
}

/// The watch has no camera, so type the number on the barcode, or open a recent scan from the phone.
struct CheckPage: View {
    @State private var history = ScanHistory.shared
    @State private var code = ""
    @State private var result: ProductInfo?
    @State private var error = ""
    var body: some View {
        List {
            TextField("Barcode number", text: $code)
                .onSubmit { Task { await lookup() } }
            if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(.orange) }
            Section("Recent checks") {
                ForEach(history.items.prefix(15)) { i in
                    Button { result = i.product } label: {
                        HStack {
                            Text("\(i.score)").font(.headline).foregroundStyle(scoreColour(i.score)).frame(width: 30)
                            Text(i.product.name).lineLimit(2).font(.footnote)
                        }
                    }
                }
            }
        }
        .containerBackground(Theme.recovery.gradient.opacity(0.15), for: .tabView)
        .navigationTitle("Processed")
        .navigationDestination(item: $result) { p in WatchResult(product: p) }
    }
    private func lookup() async {
        error = ""
        do { if let p = try await OpenFoodFacts.lookup(code) { result = p } else { error = "Not found" } } catch { self.error = error.localizedDescription }
    }
}

func scoreColour(_ s: Int) -> Color { s >= 80 ? Theme.recovery : s >= 60 ? Color(red: 0.6, green: 0.85, blue: 0.3) : s >= 40 ? Theme.stress : Color.red }

struct WatchResult: View {
    var product: ProductInfo
    var body: some View {
        let v = Processing.assess(product)
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    ScoreRing(value: Double(v.score), colour: scoreColour(v.score), lineWidth: 6).frame(width: 60, height: 60)
                    VStack(alignment: .leading) { Text(v.band).font(.headline); Text("NOVA \(v.nova)").font(.caption2).foregroundStyle(Theme.dim) }
                }
                Text(product.name).font(.footnote)
                ForEach(v.flags) { f in
                    Label(f.label, systemImage: "circle.fill").font(.caption2)
                        .foregroundStyle(f.level == .high ? Color.red : f.level == .medium ? Theme.stress : Theme.dim)
                }
                ForEach(v.positives, id: \.self) { Label($0, systemImage: "checkmark").font(.caption2).foregroundStyle(Theme.recovery) }
            }
        }
        .task { ScanHistory.shared.add(product, v) }
    }
}
