import SwiftUI
import ActivityKit
import UserNotifications
import WidgetKit

/// Keeps the Lock Screen Live Activity (and the rest-over notification) in step with the session.
@MainActor
enum StrengthLive {
    private static var activity: Activity<StrengthActivityAttributes>?

    static func setUp() {
        NextSessionStore.reloadWidgets = { WidgetCenter.shared.reloadAllTimelines() }
        StrengthSession.shared.onChange = { update() }
        // Reattach to an activity left from before the app was closed.
        activity = Activity<StrengthActivityAttributes>.activities.first
        if StrengthSession.shared.running { update() } else { endAll() }
    }

    static func state(_ s: StrengthSession) -> StrengthActivityAttributes.ContentState {
        let it = s.item, si = s.setIndex
        let row = si.flatMap { it?.sets[safe: $0] }
        let fmt: (Double) -> String = { $0 == $0.rounded() ? $0.r0 : $0.r1 }
        let target = row.map { "\(fmt($0.reps)) × \($0.kg > 0 ? "\(fmt($0.kg)) kg" : "bodyweight")" } ?? "Done"
        return .init(exercise: it?.name ?? "Session done", setNumber: si.map { $0 + 1 } ?? 0, setCount: it?.sets.count ?? 0, target: target,
                     restUntil: s.resting ? s.restUntil : nil, restTotal: s.restTotal, done: s.doneCount, total: s.totalCount, volumeKg: s.volumeKg, next: s.nextName)
    }

    static func update() {
        let s = StrengthSession.shared
        VoiceCoach.shared.sessionChanged(s)
        guard s.running else { endAll(); return }
        let content = ActivityContent(state: state(s), staleDate: nil)
        if let a = activity, a.activityState == .active {
            Task { await a.update(content) }
        } else if ActivityAuthorizationInfo().areActivitiesEnabled {
            activity = try? Activity.request(attributes: StrengthActivityAttributes(planName: s.plan?.name ?? "PT", dayName: s.dayName), content: content)
        }
        scheduleRestAlert(s.resting ? s.restUntil : nil)
    }

    static func endAll() {
        for a in Activity<StrengthActivityAttributes>.activities { Task { await a.end(nil, dismissalPolicy: .immediate) } }
        activity = nil
        scheduleRestAlert(nil)
    }

    /// A notification when the rest is over, for when the phone is in your pocket.
    private static func scheduleRestAlert(_ at: Date?) {
        let c = UNUserNotificationCenter.current()
        c.removePendingNotificationRequests(withIdentifiers: ["pt-rest"])
        guard let at, at.timeIntervalSinceNow > 1 else { return }
        let n = UNMutableNotificationContent(); n.title = "Rest over"; n.body = "Time for your next set."; n.sound = .default
        n.interruptionLevel = .timeSensitive
        c.add(UNNotificationRequest(identifier: "pt-rest", content: n, trigger: UNTimeIntervalNotificationTrigger(timeInterval: at.timeIntervalSinceNow, repeats: false)))
    }
    static func askForAlerts() { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in } }
}

/// More › Strength sessions: start today's PT session on the phone.
struct StrengthView: View {
    @State private var s = StrengthSession.shared
    @State private var day = 0
    var body: some View {
        Group {
            if s.running { StrengthLiveScreen() } else { picker }
        }
        .navigationTitle(s.running ? s.dayName : "Strength sessions")
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .task { await s.load(); if !s.running { day = s.nextDayIndex() }; await s.flushPending() }
    }

    private var picker: some View {
        List {
            if let plan = s.plan, !plan.days.isEmpty {
                Section {
                    Picker("Session", selection: $day) {
                        ForEach(plan.days.indices, id: \.self) { i in Text(plan.days[i].name + (i == s.nextDayIndex() ? " (next)" : "")).tag(i) }
                    }
                    ForEach(plan.days[safe: day]?.exercises ?? [], id: \.self) { e in
                        let t = Progression.target(e, s.logs)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(e.name)  \(e.sets) × \(e.reps)").font(.subheadline.bold())
                            Text(t.why).font(.caption).foregroundStyle(t.deload ? Theme.stress : Theme.dim)
                        }
                    }
                } header: { Text(plan.name) }
                Section {
                    Button { StrengthLive.askForAlerts(); s.start(day: day, source: "phone") } label: {
                        Label("Start \(plan.days[safe: day]?.name ?? "")", systemImage: "dumbbell.fill").font(.headline)
                    }
                } footer: { Text("Sets, rest and your next exercise show on the Lock Screen, where you can log a set or skip the rest without opening Pulse.") }
                if !s.saved.isEmpty { Text(s.saved).foregroundStyle(Theme.recovery) }
            } else {
                Section {
                    Text(s.loadError.isEmpty ? "No PT plan yet. Pick one in the web app (PT sessions › Choose a programme, or build your own), then tap Refresh." : s.loadError).foregroundStyle(Theme.dim)
                    if let url = URL(string: Settings.server + "/#/pt"), Settings.connected { Link(destination: url) { Label("Open PT sessions on the web", systemImage: "safari") } }
                    Button { Task { await s.load(); day = s.nextDayIndex() } } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                }
            }
            Section { VoiceCoachOptions() } header: { Text("Voice PT") } footer: { Text("A coach in your ears: the session brief, each exercise and weight, rest countdowns, held planks counted down, and a wrap-up. Your music dips while it talks.") }
        }
    }
}

private struct StrengthLiveScreen: View {
    @State private var s = StrengthSession.shared
    @State private var note = ""
    @State private var confirmEnd = false
    @State private var swapName = ""
    @State private var holdLeft: Int?
    var body: some View {
        List {
            Section {
                HStack {
                    Text("\(s.doneCount)/\(s.totalCount) sets").font(.subheadline)
                    Spacer()
                    Text("\(s.volumeKg.r0) kg lifted").font(.subheadline).foregroundStyle(Theme.dim)
                }
                ProgressView(value: Double(s.doneCount), total: Double(max(1, s.totalCount))).tint(Theme.strain)
            }
            if s.resting {
                Section {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                        let left = max(0, (s.restUntil ?? .now).timeIntervalSinceNow)
                        VStack(spacing: 8) {
                            Text("Rest").font(.caption).foregroundStyle(Theme.dim)
                            Text("\(Int(left) / 60):\(String(format: "%02d", Int(left) % 60))").font(.system(size: 54, weight: .semibold, design: .rounded)).monospacedDigit()
                            HStack { Button("+30 s") { s.addRest() }.buttonStyle(.bordered); Button("Skip") { s.skipRest() }.buttonStyle(.borderedProminent) }
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
            }
            if let it = s.item {
                Section {
                    Text(it.why).font(.caption).foregroundStyle(Theme.dim)
                    if let si = s.setIndex {
                        let row = it.sets[si]
                        Text("Set \(si + 1) of \(it.sets.count) · plan \(it.ex.reps)").font(.subheadline)
                        Stepper(value: Binding(get: { row.reps }, set: { s.adjust(reps: $0) }), in: 0...100, step: 1) { Text("\(row.reps.r0) reps").font(.title3.bold()) }
                        Stepper(value: Binding(get: { row.kg }, set: { s.adjust(kg: $0) }), in: 0...500, step: 1.25) { Text("\(row.kg == row.kg.rounded() ? row.kg.r0 : row.kg.r1) kg").font(.title3.bold()) }
                        if VoiceCoach.shared.on, VoiceCoach.shared.hold(it.ex.reps) != nil {
                            if let left = holdLeft {
                                HStack { Text("Hold \(left) s").font(.title2.bold()).monospacedDigit(); Spacer(); Button("Stop") { VoiceCoach.shared.stopHold() }.buttonStyle(.bordered) }
                            } else {
                                Button { VoiceCoach.shared.onHoldTick = { holdLeft = VoiceCoach.shared.holdLeft }; VoiceCoach.shared.startHold() } label: { Label("Start hold", systemImage: "timer") }.buttonStyle(.bordered)
                            }
                        }
                        HStack {
                            Button { s.complete(missed: true) } label: { Label("Missed", systemImage: "xmark") }.buttonStyle(.bordered)
                            Spacer()
                            Button { s.complete() } label: { Label("Done", systemImage: "checkmark").frame(minWidth: 120) }.buttonStyle(.borderedProminent).tint(Theme.recovery)
                        }
                    } else {
                        Text("Every set done.").foregroundStyle(Theme.recovery)
                    }
                    if it.name != it.ex.name { Button("Back to \(it.ex.name)") { s.swap(to: it.ex.name) } }
                    else if let alt = it.ex.alt { Button("Machine taken? Use \(alt)") { s.swap(to: alt) } }
                    HStack { TextField("Swap to…", text: $swapName); Button("Swap") { s.swap(to: swapName); swapName = "" }.disabled(swapName.trimmingCharacters(in: .whitespaces).isEmpty) }
                } header: { Text(it.name).font(.headline) }
            }
            Section("Exercises") {
                ForEach(s.items.indices, id: \.self) { i in
                    let it = s.items[i]
                    Button { s.go(to: i) } label: {
                        HStack {
                            Text(it.name).foregroundStyle(.primary)
                            Spacer()
                            Text(it.sets.map { $0.state == .todo ? "○" : $0.state == .done ? "●" : "✕" }.joined(separator: " ")).foregroundStyle(i == s.current ? Theme.strain : Theme.dim)
                        }
                    }
                }
            }
            Section { VoiceCoachOptions() }
            Section {
                TextField("How did it go? (your coach sees this)", text: $note, axis: .vertical)
                Button("Finish and save") { Task { await s.finish(note: note.isEmpty ? nil : note) } }.bold()
                Button("Discard session", role: .destructive) { confirmEnd = true }
            }
        }
        .confirmationDialog("Discard this session?", isPresented: $confirmEnd) { Button("Discard", role: .destructive) { s.discard() } }
    }
}
