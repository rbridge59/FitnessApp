import SwiftUI

struct MoreView: View {
    @State private var features = Features.shared
    var body: some View {
        List {
            Section {
                if features.isOn("pt") { NavigationLink { StrengthView() } label: { Label("Strength sessions", systemImage: "dumbbell.fill") } }
                if features.isOn("outdoor") { NavigationLink { OutdoorListView() } label: { Label("Outdoor walks, runs and rides", systemImage: "map.fill") } }
            }
            Section {
                if features.isOn("fasting") { NavigationLink { FastingView() } label: { Label("Fasting", systemImage: "timer") } }
                if features.isOn("meds") { NavigationLink { MedsListView() } label: { Label("Medicines and supplements", systemImage: "pills.fill") } }
            }
            Section {
                NavigationLink { JournalView() } label: { Label("Journal", systemImage: "book.closed.fill") }
                NavigationLink { CoachView() } label: { Label("Goals and weekly review", systemImage: "target") }
                NavigationLink { HassView() } label: { Label("Home Assistant sensors", systemImage: "house.fill") }
            }
            Section {
                NavigationLink { SettingsView() } label: { Label("Settings", systemImage: "gearshape.fill") }
                NavigationLink { FeatureSettingsView() } label: { Label("Features on and off", systemImage: "switch.2") }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("More")
    }
}

struct JournalView: View {
    @State private var journal = JournalStore.shared
    @State private var model = HealthModel.shared
    @State private var day = Calendar.current.date(byAdding: .day, value: 0, to: .now)!
    @State private var mood = 3
    @State private var stress = 3
    @State private var energy = 3
    @State private var saved = ""

    var body: some View {
        let d = journal.day(day)
        List {
            Section {
                counter("Water", "\(d.water.r0) ml", "drop.fill", Theme.protein) { Task { await journal.log("water", amount: 250, on: day) } }
                counter("Caffeine", "\(d.caffeineMg.r0) mg", "cup.and.saucer.fill", Theme.stress) { Task { await journal.log("caffeine", amount: 80, on: day) } }
                counter("Alcohol", "\(d.alcoholUnits.r1) units", "wineglass.fill", Theme.nutrition) { Task { await journal.log("alcohol", amount: 1, on: day) } }
            } header: { Text(Calendar.current.isDateInToday(day) ? "Today" : day.formatted(date: .abbreviated, time: .omitted)) }

            Section("Habits") {
                ForEach(JournalStore.habits) { h in
                    HStack {
                        Image(systemName: h.icon).frame(width: 24).foregroundStyle(Theme.energy)
                        Text(h.question)
                        Spacer()
                        answer(h, true, d.answers[h.id] == true)
                        answer(h, false, d.answers[h.id] == false)
                    }
                }
            }

            Section("How do you feel?") {
                Stepper("Mood \(mood)/5", value: $mood, in: 1...5)
                Stepper("Stress \(stress)/5", value: $stress, in: 1...5)
                Stepper("Energy \(energy)/5", value: $energy, in: 1...5)
                Button("Save check-in") {
                    Task {
                        do { try await ServerAPI.addMood(MoodEntry(time: ISO8601.string(.now), mood: mood, stress: stress, energy: energy)); saved = "Saved." }
                        catch { saved = error.localizedDescription }
                    }
                }
                if !saved.isEmpty { Text(saved).font(.caption).foregroundStyle(Theme.dim) }
            }

            Section {
                let impact = journal.impact(recoveryByDay: model.recoveryByDay)
                if impact.isEmpty {
                    Text("Answer the habits for a couple of weeks (at least 3 yes and 3 no days each) and Pulse will show how each one moves your next-morning recovery.")
                        .font(.footnote).foregroundStyle(Theme.dim)
                }
                ForEach(impact) { i in
                    HStack {
                        Text(i.habit.label)
                        Spacer()
                        Text("\(i.diff >= 0 ? "+" : "")\(i.diff.r0) recovery").foregroundStyle(i.diff >= 0 ? Theme.recovery : .red).monospacedDigit()
                    }
                }
            } header: { Text("What affects your recovery") }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Journal")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { day = Calendar.current.date(byAdding: .day, value: -1, to: day)! } label: { Image(systemName: "chevron.left") }
                Button { day = Calendar.current.date(byAdding: .day, value: 1, to: day)! } label: { Image(systemName: "chevron.right") }.disabled(Calendar.current.isDateInToday(day))
            }
        }
    }

    private func counter(_ t: String, _ v: String, _ icon: String, _ c: Color, add: @escaping () -> Void) -> some View {
        HStack {
            Image(systemName: icon).foregroundStyle(c).frame(width: 24)
            Text(t); Spacer(); Text(v).foregroundStyle(Theme.dim).monospacedDigit()
            Button(action: add) { Image(systemName: "plus.circle.fill").font(.title3) }.buttonStyle(.plain).foregroundStyle(c)
        }
    }

    private func answer(_ h: JournalStore.Habit, _ yes: Bool, _ on: Bool) -> some View {
        Button(yes ? "Yes" : "No") { journal.set(day, h.id, on ? nil : yes) }
            .font(.caption.bold())
            .padding(.horizontal, 10).padding(.vertical, 5)
            .background(Capsule().fill(on ? (yes ? Theme.energy : Theme.cardHi) : Color.clear))
            .overlay(Capsule().stroke(Theme.line))
            .foregroundStyle(on && yes ? Color.black : Color.white)
            .buttonStyle(.plain)
    }
}

struct CoachView: View {
    @State private var insights: ServerInsights?
    @State private var error = ""
    @State private var busy = false
    var body: some View {
        List {
            if !error.isEmpty { Text(error).foregroundStyle(.orange) }
            if let i = insights {
                Section("Today's suggestion") {
                    Text(i.readiness.suggestion.title).font(.headline)
                    Text(i.readiness.suggestion.text).foregroundStyle(Theme.dim)
                }
                Section("Goals") {
                    if i.goals.isEmpty { Text("Set goals on the web app's Health page.").foregroundStyle(Theme.dim) }
                    ForEach(i.goals) { g in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack { Text(g.label ?? g.type); Spacer(); Text("\(Int(g.progress?.pct ?? 0))%").foregroundStyle(Theme.dim) }
                            Bar(fraction: (g.progress?.pct ?? 0) / 100, colour: Theme.energy, height: 6)
                        }
                    }
                }
                Section("Weekly review") {
                    if let ai = i.ai {
                        Text(ai.headline).font(.headline)
                        Text(ai.summary)
                        ForEach(ai.wins, id: \.self) { Label($0, systemImage: "checkmark.seal.fill").foregroundStyle(Theme.recovery) }
                        ForEach(ai.watch, id: \.self) { Label($0, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Theme.stress) }
                        ForEach(ai.nextWeek, id: \.self) { Label($0, systemImage: "arrow.right.circle.fill") }
                    } else if i.aiConfigured {
                        Button(busy ? "Writing…" : "Write this week's review") {
                            Task { busy = true; defer { busy = false }; do { if let r = try await ServerAPI.generateReview() { insights?.ai = r } } catch { self.error = error.localizedDescription } }
                        }
                        .disabled(busy)
                    } else { Text("Add ANTHROPIC_API_KEY to the server to turn on AI reviews.").foregroundStyle(Theme.dim) }
                }
            } else if error.isEmpty { ProgressView() }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Goals and review")
        .task { do { insights = try await ServerAPI.insights() } catch { self.error = error.localizedDescription } }
    }
}

struct HassView: View {
    @State private var sensors: [HassSensor] = []
    @State private var error = ""
    var body: some View {
        List {
            if !error.isEmpty { Text(error).foregroundStyle(.orange) }
            ForEach(["garmin", "withings", "apple"], id: \.self) { src in
                let list = sensors.filter { $0.source == src && Double($0.state) != nil }
                if !list.isEmpty {
                    Section(src == "garmin" ? "Garmin Connect" : src == "withings" ? "Withings" : "Apple Health (Hume etc.)") {
                        ForEach(list) { s in
                            HStack { Text(s.name).lineLimit(1); Spacer(); Text("\(s.state) \(s.unit)").foregroundStyle(Theme.dim).monospacedDigit() }
                        }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Home Assistant")
        .task { do { sensors = try await ServerAPI.hassSensors() } catch { self.error = error.localizedDescription } }
    }
}

struct SettingsView: View {
    @State private var server = Settings.server
    @State private var key = Settings.appKey
    @State private var birthYear = Settings.birthYear.map(String.init) ?? ""
    @State private var kcal = Settings.calorieTarget.r0
    @State private var protein = Settings.proteinTarget.r0
    @State private var status = ""
    var body: some View {
        Form {
            Section {
                TextField("Server", text: $server).textInputAutocapitalization(.never).keyboardType(.URL).autocorrectionDisabled()
                SecureField("Phone key or app key", text: $key)
                Button("Save and test") {
                    Settings.server = server.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                    Settings.appKey = key
                    PhoneLink.shared.push()
                    Task {
                        do { let i = try await ServerAPI.insights(); status = "Connected."; if let t = i.calorieTarget { Settings.calorieTarget = t; kcal = t.r0 }; await FoodStore.shared.sync(); await HealthUpload.runIfDue(force: true) }
                        catch { status = error.localizedDescription }
                    }
                }
                if Settings.connected {
                    Button("Send Health data now") {
                        Task { do { try await HealthUpload.send(days: 60); UserDefaults.standard.set(Date.now, forKey: "healthUploadAt"); status = "Health data sent." } catch { status = error.localizedDescription } }
                    }
                }
                if !status.isEmpty { Text(status).font(.footnote).foregroundStyle(Theme.dim) }
            } header: { Text("Fitness server (optional)") } footer: {
                Text("Syncs the food log and journal with the web app, sends your Apple Health data (including Hume) to it each time you open Pulse, and brings back goals and the AI review. Make a personal phone key on the website in Settings > Your devices. Everything else works without it.")
            }
            Section("You") {
                TextField("Birth year (for max heart rate)", text: $birthYear).keyboardType(.numberPad)
                TextField("Daily calories", text: $kcal).keyboardType(.numberPad)
                TextField("Daily protein (g)", text: $protein).keyboardType(.numberPad)
                Button("Save") {
                    Settings.birthYear = Int(birthYear)
                    if let v = Double(kcal) { Settings.calorieTarget = v }
                    if let v = Double(protein) { Settings.proteinTarget = v }
                    PhoneLink.shared.push()
                    Task { await HealthModel.shared.refresh() }
                }
            }
            Section("Apple Health") {
                Button("Review Health permissions") { Task { await HealthModel.shared.authorise() } }
                Text("To change access later: Settings app > Health > Data Access & Devices > Pulse.").font(.footnote).foregroundStyle(Theme.dim)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Settings")
    }
}
