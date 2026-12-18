import SwiftUI

/// Third page: start today's PT session from your plan.
struct StrengthStartPage: View {
    @State private var s = StrengthSession.shared
    @State private var rec = StrengthRecorder.shared
    @State private var day = 0
    var body: some View {
        List {
            if let plan = s.plan, !plan.days.isEmpty {
                Picker("Session", selection: $day) {
                    ForEach(plan.days.indices, id: \.self) { i in Text(plan.days[i].name + (i == s.nextDayIndex() ? " (next)" : "")).tag(i) }
                }
                Button { Task { await rec.start(day: day) } } label: {
                    Label("Start \(plan.days[safe: day]?.name ?? "")", systemImage: "dumbbell.fill").font(.headline)
                }
                .tint(Theme.strain)
                Section(plan.name) {
                    ForEach(plan.days[safe: day]?.exercises ?? [], id: \.self) { e in
                        Text("\(e.name) \(e.sets)×\(e.reps)").font(.footnote)
                    }
                }
                if !s.saved.isEmpty { Text(s.saved).font(.footnote).foregroundStyle(Theme.recovery) }
            } else {
                Text(s.loadError.isEmpty ? "Choose a PT plan in the web app (PT sessions), then it shows here." : s.loadError).font(.footnote)
                Button("Refresh") { Task { await s.load() } }
            }
        }
        .containerBackground(Theme.strain.gradient.opacity(0.2), for: .tabView)
        .navigationTitle("Strength")
        .task { await s.load(); day = s.nextDayIndex(); await s.flushPending() }
    }
}

/// During the session: the set, the crown to change reps or weight, a full-screen rest countdown.
struct StrengthLiveView: View {
    @State private var s = StrengthSession.shared
    @State private var rec = StrengthRecorder.shared
    @State private var page = 1
    var body: some View {
        TabView(selection: $page) {
            StrengthControls().tag(0)
            Group { if s.resting { RestView() } else { SetView() } }.tag(1)
            StrengthList().tag(2)
        }
        .tabViewStyle(.page)
    }
}

private struct SetView: View {
    @State private var s = StrengthSession.shared
    @State private var editing: Field = .reps
    @State private var crown = 0.0
    @State private var showRPE = false
    enum Field { case reps, kg }

    var body: some View {
        if let it = s.item, let si = s.setIndex {
            let row = it.sets[si]
            VStack(spacing: 4) {
                HStack {
                    Text(it.name).font(.headline).lineLimit(2).minimumScaleFactor(0.7)
                    Spacer()
                    if let hr = s.heartRate { Label("\(hr.r0)", systemImage: "heart.fill").font(.caption2).foregroundStyle(Theme.nutrition) }
                }
                Text("Set \(si + 1) of \(it.sets.count) · \(it.ex.reps)").font(.caption2).foregroundStyle(Theme.dim)
                HStack(spacing: 6) {
                    numberBox(row.reps == row.reps.rounded() ? row.reps.r0 : row.reps.r1, "reps", editing == .reps) { editing = .reps; crown = row.reps }
                    numberBox(row.kg == row.kg.rounded() ? row.kg.r0 : row.kg.r1, "kg", editing == .kg) { editing = .kg; crown = row.kg }
                }
                .focusable(true)
                .digitalCrownRotation($crown, from: 0, through: editing == .reps ? 100 : 500, by: editing == .reps ? 1 : 0.5, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
                .onChange(of: crown) { _, v in if editing == .reps { s.adjust(reps: v) } else { s.adjust(kg: v) } }
                .onAppear { crown = editing == .reps ? row.reps : row.kg }
                .onChange(of: si) { _, _ in crown = editing == .reps ? (s.item?.sets[safe: s.setIndex ?? 0]?.reps ?? 0) : (s.item?.sets[safe: s.setIndex ?? 0]?.kg ?? 0) }
                HStack {
                    Button { s.complete(missed: true) } label: { Image(systemName: "xmark") }.tint(.gray)
                    Button { s.complete(); showRPE = true } label: { Label("Done", systemImage: "checkmark") }.tint(Theme.recovery)
                }
            }
            .sheet(isPresented: $showRPE) { RPEPicker { v in s.setRPE(v); showRPE = false } }
        } else {
            VStack(spacing: 8) {
                Image(systemName: "checkmark.seal.fill").font(.largeTitle).foregroundStyle(Theme.recovery)
                Text("All sets done").font(.headline)
                Text("Swipe right for End").font(.caption2).foregroundStyle(Theme.dim)
            }
        }
    }
    private func numberBox(_ v: String, _ unit: String, _ on: Bool, tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            VStack(spacing: 0) {
                Text(v).font(.system(size: 30, weight: .semibold, design: .rounded)).monospacedDigit()
                Text(unit).font(.caption2).foregroundStyle(Theme.dim)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 4)
            .background(RoundedRectangle(cornerRadius: 10).stroke(on ? Theme.strain : Theme.line, lineWidth: on ? 2 : 1))
        }
        .buttonStyle(.plain)
    }
}

/// RPE straight after a set (optional: tap Skip).
private struct RPEPicker: View {
    var pick: (Double?) -> Void
    var body: some View {
        ScrollView {
            VStack(spacing: 4) {
                Text("How hard? (RPE)").font(.headline)
                ForEach([10.0, 9, 8, 7, 6], id: \.self) { v in
                    Button { pick(v) } label: {
                        HStack { Text(v.r0).bold(); Text(v == 10 ? "Nothing left" : v == 9 ? "1 more rep" : v == 8 ? "2 more" : v == 7 ? "3 more" : "Easy").font(.caption2) ; Spacer() }
                    }
                    .tint(v >= 9.5 ? .red : v >= 8.5 ? .orange : v >= 7.5 ? .yellow : .green)
                }
                Button("Skip") { pick(nil) }
            }
        }
    }
}

private struct RestView: View {
    @State private var s = StrengthSession.shared
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { _ in
            let left = max(0, (s.restUntil ?? .now).timeIntervalSinceNow)
            VStack(spacing: 6) {
                ZStack {
                    Circle().stroke(Theme.line, lineWidth: 8)
                    Circle().trim(from: 0, to: s.restTotal > 0 ? left / s.restTotal : 0).rotation(.degrees(-90)).stroke(Theme.energy, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                    VStack(spacing: 0) {
                        Text("\(Int(left) / 60):\(String(format: "%02d", Int(left) % 60))").font(.system(size: 34, weight: .semibold, design: .rounded)).monospacedDigit()
                        Text("Rest").font(.caption2).foregroundStyle(Theme.dim)
                    }
                }
                .padding(.horizontal, 10)
                if let it = s.item, let si = s.setIndex { Text("Next: \(it.name), set \(si + 1)").font(.caption2).lineLimit(1) }
                HStack {
                    Button("+30 s") { s.addRest() }
                    Button("Skip") { s.skipRest() }.tint(Theme.energy)
                }
            }
        }
    }
}

private struct StrengthControls: View {
    @State private var s = StrengthSession.shared
    @State private var rec = StrengthRecorder.shared
    @State private var confirmEnd = false
    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text("\(s.doneCount)/\(s.totalCount) sets · \(s.volumeKg.r0) kg").font(.footnote)
                if !rec.error.isEmpty { Text(rec.error).font(.caption2).foregroundStyle(.orange) }
                Button { rec.lock() } label: { Label("Lock", systemImage: "lock.fill") }
                Button { s.nextExercise() } label: { Label("Next exercise", systemImage: "forward.fill") }
                if let it = s.item {
                    Button { s.swap(to: it.name != it.ex.name ? it.ex.name : (it.ex.alt ?? it.name)) } label: {
                        Label(it.name != it.ex.name ? "Back to \(it.ex.name)" : it.ex.alt.map { "Machine taken: \($0)" } ?? "No backup planned", systemImage: "arrow.triangle.swap")
                    }
                    .disabled(it.name == it.ex.name && it.ex.alt == nil)
                }
                Button { confirmEnd = true } label: { Label("End", systemImage: "stop.fill") }.tint(.red)
            }
        }
        .confirmationDialog("End session?", isPresented: $confirmEnd) {
            Button("Save") { Task { await rec.finish() } }
            Button("Discard", role: .destructive) { rec.discard() }
        }
    }
}

private struct StrengthList: View {
    @State private var s = StrengthSession.shared
    var body: some View {
        List {
            ForEach(s.items.indices, id: \.self) { i in
                let it = s.items[i]
                Button { s.go(to: i) } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(it.name).font(.footnote).lineLimit(2)
                            Text(it.sets.map { $0.state == .todo ? "·" : $0.state == .done ? "✓" : "✗" }.joined(separator: " ")).font(.caption2).foregroundStyle(Theme.dim)
                        }
                        Spacer()
                        if i == s.current { Image(systemName: "chevron.right").foregroundStyle(Theme.strain) }
                    }
                }
            }
        }
    }
}
