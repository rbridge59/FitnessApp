import SwiftUI
import UserNotifications

// iPhone screens for fasting, medicines, food search, saved meals and feature switches.

// MARK: Fasting

struct FastingView: View {
    @State private var store = FastingStore.shared
    @State private var target: Double = 16
    @State private var startedEarlier = false
    @State private var startAt = Date.now

    var body: some View {
        List {
            Section {
                if let c = store.status?.current {
                    TimelineView(.periodic(from: .now, by: 30)) { ctx in
                        let h = ctx.date.timeIntervalSince(c.startDate) / 3600
                        VStack(spacing: 12) {
                            ScoreRing(value: min(100, h / c.targetH * 100), colour: Theme.energy, lineWidth: 14, label: hoursText(h), caption: "of \(Int(c.targetH)) h")
                                .frame(width: 180, height: 180)
                            Text(stageFor(h)?.label ?? c.stage.label).font(.headline)
                            Text(stageFor(h)?.text ?? c.stage.text).font(.footnote).foregroundStyle(Theme.dim).multilineTextAlignment(.center)
                            Text(h >= c.targetH ? "Target reached. End it whenever you eat." : "Ends \(c.endDate.formatted(date: .omitted, time: .shortened))").font(.subheadline)
                        }
                        .frame(maxWidth: .infinity).padding(.vertical, 8)
                    }
                    Button("End fast") { Task { await store.stop() } }.tint(Theme.energy)
                    Button("Cancel (don't save)", role: .destructive) { Task { await store.cancel() } }
                } else {
                    Picker("Fast", selection: $target) {
                        ForEach(store.status?.presets ?? [], id: \.hours) { p in Text(p.label).tag(p.hours) }
                    }
                    Toggle("I started earlier", isOn: $startedEarlier)
                    if startedEarlier { DatePicker("Last ate at", selection: $startAt, in: Date.now.addingTimeInterval(-48 * 3600)...Date.now) }
                    Button("Start \(Int(target)) hour fast") { Task { await store.start(hours: target, at: startedEarlier ? startAt : .now) } }.tint(Theme.energy)
                }
                if !store.error.isEmpty { Text(store.error).font(.footnote).foregroundStyle(.orange) }
            }
            if let s = store.status {
                Section("Last 30 days") {
                    LabeledContent("Streak", value: "\(s.streak) day\(s.streak == 1 ? "" : "s")")
                    LabeledContent("Fasts", value: "\(s.last30.count) (\(s.last30.met) hit target)")
                    if let a = s.last30.avgH { LabeledContent("Average", value: "\(a.r1) h") }
                }
                if !s.history.isEmpty {
                    Section("History") {
                        ForEach(s.history.prefix(15)) { f in
                            HStack {
                                Image(systemName: f.met ? "checkmark.circle.fill" : "circle").foregroundStyle(f.met ? Theme.recovery : Theme.dim)
                                Text((ISO8601.parse(f.end) ?? .now).formatted(date: .abbreviated, time: .shortened))
                                Spacer(); Text("\(f.hours.r1) / \(Int(f.targetH)) h").foregroundStyle(Theme.dim).monospacedDigit()
                            }
                        }
                    }
                }
            }
            Section { Text("Stages are rough guides from the time since you last ate, not measurements. Don't fast if you're pregnant, diabetic on medication, or have had an eating disorder, unless your doctor says it's fine.").font(.footnote).foregroundStyle(Theme.dim) }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Fasting")
        .task { await store.load(); if let t = store.status?.targetH { target = t } }
        .refreshable { await store.load() }
    }
    private func stageFor(_ h: Double) -> FastStage? { (store.status?.current).flatMap { _ in fastStages.last { h >= $0.from } } }
}

// MARK: Medicines

struct MedsListView: View {
    @State private var store = MedsStore.shared
    @State private var editing: Medicine?

    var body: some View {
        List {
            if !store.error.isEmpty { Text(store.error).font(.footnote).foregroundStyle(.orange) }
            if let v = store.view {
                Section {
                    if v.today.isEmpty { Text("Nothing scheduled today.").foregroundStyle(Theme.dim) }
                    ForEach(v.today) { d in
                        HStack {
                            VStack(alignment: .leading) {
                                Text("\(d.time)  \(d.name)").font(.body.weight(.medium))
                                Text([d.dose, d.withFood == true ? "with food" : nil].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.dim)
                            }
                            Spacer()
                            switch d.state {
                            case "taken": Label("Taken", systemImage: "checkmark.circle.fill").foregroundStyle(Theme.recovery).font(.caption)
                            case "skipped": Text("Skipped").font(.caption).foregroundStyle(Theme.dim)
                            default:
                                Button("Skip") { Task { await store.log(d, taken: false) } }.buttonStyle(.bordered).font(.caption)
                                Button("Take") { Task { await store.log(d, taken: true) } }.buttonStyle(.borderedProminent).tint(d.state == "missed" ? .orange : Theme.energy).font(.caption)
                            }
                        }
                    }
                } header: { Text("Today") } footer: {
                    if let p = v.adherence.pct { Text("\(p)% of doses taken over the last 30 days.") }
                }
                Section("Your medicines and supplements") {
                    ForEach(v.items) { m in
                        Button { editing = m } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(m.name).foregroundStyle(m.active ? .white : Theme.dim)
                                    Text([m.dose, m.times.joined(separator: ", "), m.days.isEmpty ? nil : dayNames(m.days)].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.dim)
                                }
                                Spacer()
                                if let s = m.stockInfo, let left = s.stock { Text("\(Int(left)) left").font(.caption).foregroundStyle(s.low ? .orange : Theme.dim) }
                            }
                        }
                    }
                    Button { editing = Medicine(id: "", name: "") } label: { Label("Add a medicine or supplement", systemImage: "plus") }
                }
            } else { ProgressView() }
            Section { Text("Reminders come from this iPhone (and your watch), and from Home Assistant if phone alerts are on. Pulse doesn't give medical advice: follow your prescription.").font(.footnote).foregroundStyle(Theme.dim) }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Medicines")
        .task { await store.load() }
        .refreshable { await store.load() }
        .sheet(item: $editing) { m in MedEditor(med: m) }
    }
}

let weekdayShort = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
func dayNames(_ d: [Int]) -> String { d.map { weekdayShort[$0] }.joined(separator: " ") }

struct MedEditor: View {
    @State var med: Medicine
    @Environment(\.dismiss) private var dismiss
    @State private var newTime = Calendar.current.date(bySettingHour: 8, minute: 0, second: 0, of: .now)!
    @State private var stock = ""
    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $med.name)
                TextField("Dose (e.g. 1 tablet, 1000 IU)", text: $med.dose)
                Picker("Type", selection: $med.kind) { Text("Medicine").tag("medicine"); Text("Supplement").tag("supplement") }
                Section("Times") {
                    ForEach(med.times, id: \.self) { t in Text(t) }.onDelete { med.times.remove(atOffsets: $0) }
                    HStack {
                        DatePicker("Add", selection: $newTime, displayedComponents: .hourAndMinute)
                        Button("Add") { let f = DateFormatter(); f.dateFormat = "HH:mm"; let t = f.string(from: newTime); if !med.times.contains(t) { med.times.append(t); med.times.sort() } }
                    }
                }
                Section("Days (none ticked = every day)") {
                    HStack {
                        ForEach(0..<7, id: \.self) { i in
                            let on = med.days.contains(i)
                            Button(String(weekdayShort[i].prefix(2))) { if on { med.days.removeAll { $0 == i } } else { med.days.append(i); med.days.sort() } }
                                .buttonStyle(.bordered).tint(on ? Theme.energy : .gray).font(.caption)
                        }
                    }
                }
                Section("Stock (optional)") {
                    TextField("How many you have", text: $stock).keyboardType(.decimalPad)
                    Stepper("Per dose: \(med.perDose.r0)", value: $med.perDose, in: 1...20)
                }
                Toggle("Take with food", isOn: $med.withFood)
                Toggle("Remind me", isOn: $med.remind)
                Toggle("Active", isOn: $med.active)
                TextField("Note", text: $med.note, axis: .vertical)
                if !med.id.isEmpty {
                    Button("Delete", role: .destructive) { Task { await MedsStore.shared.delete(med); dismiss() } }
                }
            }
            .navigationTitle(med.id.isEmpty ? "Add" : med.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        med.stock = Double(stock)
                        Task { await MedsStore.shared.save(med, isNew: med.id.isEmpty); await MedReminders.requestPermission(); dismiss() }
                    }.disabled(med.name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear { stock = med.stock.map { $0.r0 } ?? "" }
        }
    }
}

/// Local reminders, repeating weekly, so they work with no signal. Replaced every time the list loads.
@MainActor enum MedReminders {
    static func requestPermission() async { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) }
    static func schedule(_ items: [Medicine]) async {
        let c = UNUserNotificationCenter.current()
        let old = await c.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix("med.") }
        c.removePendingNotificationRequests(withIdentifiers: old)
        guard Features.shared.isOn("meds") else { return }
        var count = 0
        for m in items where m.active && m.remind {
            for t in m.times {
                let hm = t.split(separator: ":").compactMap { Int($0) }
                guard hm.count == 2 else { continue }
                // Calendar weekday: Sunday = 1. Ours: Monday = 0.
                let days = m.days.isEmpty ? [nil] : m.days.map { Optional(($0 + 1) % 7 + 1) }
                for wd in days {
                    guard count < 60 else { return } // iOS keeps at most 64
                    var dc = DateComponents(); dc.hour = hm[0]; dc.minute = hm[1]; dc.weekday = wd
                    let content = UNMutableNotificationContent()
                    content.title = "\(m.name)\(m.dose.isEmpty ? "" : " · \(m.dose)")"
                    content.body = m.withFood ? "Time to take it, with food." : "Time to take it."
                    content.sound = .default
                    try? await c.add(UNNotificationRequest(identifier: "med.\(m.id).\(t).\(wd ?? 0)", content: content, trigger: UNCalendarNotificationTrigger(dateMatching: dc, repeats: true)))
                    count += 1
                }
            }
        }
    }
}

// MARK: Food search and saved meals

struct FoodSearchSheet: View {
    var onAdd: (FoodEntry) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var q = ""
    @State private var results: [FoodHit] = []
    @State private var notes: [String] = []
    @State private var busy = false
    @State private var picked: FoodHit?

    var body: some View {
        NavigationStack {
            List {
                if busy { ProgressView() }
                ForEach(notes, id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
                ForEach(results) { r in
                    Button { picked = r } label: {
                        HStack {
                            VStack(alignment: .leading) {
                                Text(r.name).lineLimit(2)
                                Text([r.brand, r.sourceLabel].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.dim)
                            }
                            Spacer()
                            if let k = r.portion?["kcal"] { Text("\(k.r0) kcal").foregroundStyle(Theme.dim) }
                            else if let k = r.per100?["kcal"] { Text("\(k.r0)/100 g").font(.caption).foregroundStyle(Theme.dim) }
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            .searchable(text: $q, placement: .navigationBarDrawer(displayMode: .always), prompt: "Banana, Weetabix, chicken breast…")
            .onSubmit(of: .search) { Task { await search() } }
            .task(id: q) { try? await Task.sleep(for: .milliseconds(500)); if !Task.isCancelled { await search() } }
            .navigationTitle("Search foods")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
            .sheet(item: $picked) { r in AmountSheet(hit: r) { e in onAdd(e); dismiss() } }
        }
    }
    private func search() async {
        guard q.count >= 2 else { results = []; return }
        busy = true; defer { busy = false }
        do { let r = try await ServerAPI.searchFood(q); results = r.results; notes = r.errors } catch { notes = [error.localizedDescription] }
    }
}

/// Pick how much: grams for a database food, servings for a saved meal or recipe.
struct AmountSheet: View {
    var hit: FoodHit
    var onAdd: (FoodEntry) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var grams = ""
    @State private var servings = 1.0
    @State private var error = ""
    var body: some View {
        NavigationStack {
            Form {
                Text(hit.name).font(.headline)
                if hit.mealId != nil {
                    Stepper("Servings: \(servings.r1)", value: $servings, in: 0.5...10, step: 0.5)
                    if let k = hit.portion?["kcal"] { Text("\((k * servings).r0) kcal").foregroundStyle(Theme.dim) }
                } else if hit.per100 != nil {
                    TextField("Grams", text: $grams).keyboardType(.decimalPad)
                    if let s = hit.serving { Button("One serving (\(s.label))") { grams = s.g.r0 } }
                    if let p = hit.per100, let g = Double(grams) { let n = scaled(p, grams: g); Text("\((n["kcal"] ?? 0).r0) kcal · P \((n["protein"] ?? 0).r0) C \((n["carbs"] ?? 0).r0) F \((n["fat"] ?? 0).r0)").foregroundStyle(Theme.dim) }
                } else if let n = hit.portion {
                    Text("\((n["kcal"] ?? 0).r0) kcal, as you logged it before").foregroundStyle(Theme.dim)
                }
                if !error.isEmpty { Text(error).foregroundStyle(.orange) }
            }
            .navigationTitle("How much?")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Add") { Task { await add() } } }
            }
            .onAppear { grams = (hit.serving?.g ?? 100).r0 }
        }
    }
    private func add() async {
        if let id = hit.mealId {
            // The server logs it (one line per item), then the food log syncs.
            do { _ = try await ServerAPI.logMeal(id, servings: servings, meal: FoodStore.meal(for: .now)); await FoodStore.shared.sync(); FoodStore.shared.message = "Added \(hit.name)."; dismiss() }
            catch { self.error = error.localizedDescription }
        } else if let p = hit.per100, let g = Double(grams), g > 0 {
            onAdd(.from(name: hit.name, scaled(p, grams: g), grams: g, source: "search", barcode: hit.barcode))
        } else if let n = hit.portion {
            onAdd(.from(name: hit.name, n, grams: hit.serving?.g, source: "search", barcode: hit.barcode))
        }
    }
}

struct SavedMealsSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var meals: [SavedMeal] = []
    @State private var error = ""
    @State private var picked: FoodHit?
    var body: some View {
        NavigationStack {
            List {
                if !error.isEmpty { Text(error).foregroundStyle(.orange) }
                if meals.isEmpty && error.isEmpty { Text("Save a meal from the food log on the website, or import a recipe there, and it shows up here.").foregroundStyle(Theme.dim) }
                ForEach(meals) { m in
                    Button { picked = FoodHit(id: m.id, source: m.kind, name: m.name, portion: m.portion, mealId: m.id) } label: {
                        HStack {
                            Image(systemName: m.kind == "recipe" ? "book.fill" : "fork.knife").foregroundStyle(Theme.nutrition)
                            Text(m.name); Spacer()
                            Text("\((m.portion?["kcal"] ?? 0).r0) kcal\(m.kind == "recipe" ? " a serving" : "")").foregroundStyle(Theme.dim).font(.caption)
                        }
                    }.buttonStyle(.plain)
                }
            }
            .navigationTitle("Meals and recipes")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
            .task { do { meals = try await ServerAPI.savedMeals() } catch { self.error = error.localizedDescription } }
            .sheet(item: $picked) { h in AmountSheet(hit: h) { _ in }.onDisappear { dismiss() } }
        }
    }
}

// MARK: Feature switches

struct FeatureSettingsView: View {
    @State private var features = Features.shared
    var body: some View {
        List {
            if !Settings.connected { Text("Connect to your fitness server in Settings to change these. They're shared with the website.").foregroundStyle(Theme.dim) }
            if !features.error.isEmpty { Text(features.error).foregroundStyle(.orange) }
            ForEach(Array(Dictionary(grouping: features.list, by: \.group).keys.sorted { order($0) < order($1) }), id: \.self) { g in
                Section(g) {
                    ForEach(features.list.filter { $0.group == g }) { f in
                        Toggle(isOn: Binding(get: { features.isOn(f.id) }, set: { v in Task { await features.set(f.id, v) } })) {
                            VStack(alignment: .leading) { Text(f.label); Text(f.text).font(.caption).foregroundStyle(Theme.dim) }
                        }
                        .tint(Theme.energy)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Features")
        .task { await features.load() }
    }
    private func order(_ g: String) -> Int { ["Training", "Health", "Food", "People and connections"].firstIndex(of: g) ?? 9 }
}
