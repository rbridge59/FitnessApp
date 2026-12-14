import SwiftUI
import Charts
import HealthKit

struct TodayView: View {
    @State private var model = HealthModel.shared
    @State private var food = FoodStore.shared
    @State private var journal = JournalStore.shared
    @State private var server: ServerInsights?

    var body: some View {
        let s = model.scores
        ScrollView {
            VStack(spacing: 14) {
                header
                HStack(spacing: 10) {
                    NavigationLink { StrainDetail() } label: { bigRing("Strain", s.strain, Theme.strain) }
                    NavigationLink { RecoveryDetail() } label: { bigRing("Recovery", s.recovery, Theme.recovery) }
                    NavigationLink { SleepDetail() } label: { bigRing("Sleep", s.sleep, Theme.sleep) }
                }
                .buttonStyle(.plain)

                suggestion(s)
                energyCard(s)
                stressCard(s)
                activityCard
                nutritionCard
                hydrationCard
                weekCard
                if let ai = server?.ai {
                    Card(title: "Weekly review") {
                        Text(ai.headline).font(.subheadline.weight(.semibold))
                        Text(ai.summary).font(.footnote).foregroundStyle(Theme.dim)
                    }
                }
                if let u = model.updated { Text("Updated \(u.formatted(date: .omitted, time: .shortened))").font(.caption2).foregroundStyle(Theme.dim) }
            }
            .padding(.horizontal)
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Today")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { if model.loading { ProgressView() } } }
        .refreshable { await model.refresh(); await food.sync(); server = try? await ServerAPI.insights() }
        .task {
            if model.updated == nil { await model.refresh() }
            server = try? await ServerAPI.insights()
        }
    }

    private var header: some View {
        HStack {
            VStack(alignment: .leading) {
                Text(Date.now.formatted(.dateTime.weekday(.wide).day().month(.wide))).font(.subheadline).foregroundStyle(Theme.dim)
                Text(greeting).font(.title2.bold())
            }
            Spacer()
        }
        .padding(.top, 4)
    }

    private var greeting: String {
        let h = Calendar.current.component(.hour, from: .now)
        return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"
    }

    private func bigRing(_ title: String, _ v: Double?, _ c: Color) -> some View {
        VStack(spacing: 8) {
            ScoreRing(value: v ?? 0, colour: c, lineWidth: 9, label: v.map { "\(Int($0.rounded()))" } ?? "–").frame(height: 96)
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(Theme.dim)
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Theme.card))
    }

    private func suggestion(_ s: Scores) -> some View {
        let r = s.recovery ?? 50
        let (title, text): (String, String) =
            s.recovery == nil ? ("Wear your watch to bed", "Recovery needs a night of heart-rate variability and resting heart rate data.")
            : r >= 67 ? ("Primed to push", "Recovery is high. A hard session today will be well absorbed: aim for strain \(Int(s.strainTarget.lowerBound))-\(Int(s.strainTarget.upperBound)).")
            : r >= 34 ? ("Steady day", "Recovery is moderate. Train at a comfortable effort: aim for strain \(Int(s.strainTarget.lowerBound))-\(Int(s.strainTarget.upperBound)).")
            : ("Prioritise rest", "Recovery is low. Keep it light (walk, mobility) and get to bed early tonight.")
        return Card {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "sparkles").foregroundStyle(Theme.band(r)).font(.title3)
                VStack(alignment: .leading, spacing: 4) {
                    Text(server?.readiness.suggestion.title ?? title).font(.headline)
                    Text(server?.readiness.suggestion.text ?? text).font(.subheadline).foregroundStyle(Theme.dim)
                    HStack {
                        Text("Strain so far \(Int(s.strain.rounded()))").font(.caption)
                        Bar(fraction: s.strain / max(1, s.strainTarget.upperBound), colour: Theme.strain, height: 6)
                    }
                    .padding(.top, 4)
                }
            }
        }
    }

    private func energyCard(_ s: Scores) -> some View {
        Card(title: "Energy bank", trailing: s.energy.map { "\(Int($0.rounded()))%" }) {
            if s.energyByHour.count > 1 {
                Chart(s.energyByHour.map { Vital.Point(date: $0.0, value: $0.1) }, id: \.date) { p in
                    AreaMark(x: .value("Time", p.date), y: .value("Energy", p.value))
                        .foregroundStyle(LinearGradient(colors: [Theme.energy.opacity(0.5), Theme.energy.opacity(0.02)], startPoint: .top, endPoint: .bottom))
                        .interpolationMethod(.monotone)
                    LineMark(x: .value("Time", p.date), y: .value("Energy", p.value)).foregroundStyle(Theme.energy).interpolationMethod(.monotone)
                }
                .chartYScale(domain: 0...100)
                .chartYAxis { AxisMarks(values: [0, 50, 100]) }
                .frame(height: 110)
                Text("Charged by recovery and sleep, drained by strain and stress through the day.").font(.caption).foregroundStyle(Theme.dim)
            } else {
                Text("Fills in once there's a night of sleep and heart data.").font(.footnote).foregroundStyle(Theme.dim)
            }
        }
    }

    private func stressCard(_ s: Scores) -> some View {
        Card(title: "Stress", trailing: s.stress.map { stressLabel($0) }) {
            if s.stressByHour.isEmpty {
                Text("Needs heart-rate readings from your watch today.").font(.footnote).foregroundStyle(Theme.dim)
            } else {
                Chart(s.stressByHour.map { Vital.Point(date: $0.0, value: $0.1) }, id: \.date) { p in
                    BarMark(x: .value("Hour", p.date, unit: .hour), y: .value("Stress", p.value))
                        .foregroundStyle(p.value >= 67 ? Color.red : p.value >= 34 ? Theme.stress : Theme.recovery)
                        .cornerRadius(3)
                }
                .chartYScale(domain: 0...100)
                .chartYAxis(.hidden)
                .frame(height: 80)
            }
        }
    }
    private func stressLabel(_ v: Double) -> String { v >= 67 ? "High" : v >= 34 ? "Medium" : "Low" }

    private var activityCard: some View {
        Card(title: "Activity") {
            HStack {
                stat("Steps", model.steps.r0, "figure.walk")
                stat("Active", "\(model.activeKcal.r0) kcal", "flame.fill")
                stat("Zone 2+", "\(Int(model.scores.zoneMinutes.dropFirst().reduce(0, +))) min", "heart.fill")
            }
            let today = model.workouts.filter { Calendar.current.isDateInToday($0.startDate) }
            ForEach(today, id: \.uuid) { w in
                HStack {
                    Image(systemName: workoutIcon(w.workoutActivityType)).foregroundStyle(Theme.strain)
                    Text(w.workoutActivityType.name)
                    Spacer()
                    Text("\(Int(w.duration / 60)) min").foregroundStyle(Theme.dim)
                }
                .font(.subheadline)
            }
        }
    }

    private var nutritionCard: some View {
        let t = food.totals(.now)
        return Card(title: "Nutrition", trailing: "\(t.kcal.r0) / \(Settings.calorieTarget.r0) kcal") {
            Bar(fraction: t.kcal / Settings.calorieTarget, colour: Theme.nutrition)
            HStack(spacing: 14) {
                macro("Protein", t.protein, Settings.proteinTarget, Theme.protein)
                macro("Carbs", t.carbs, Settings.calorieTarget * 0.45 / 4, Theme.carbs)
                macro("Fat", t.fat, Settings.calorieTarget * 0.3 / 9, Theme.fat)
            }
        }
    }

    private var hydrationCard: some View {
        let d = journal.day(.now)
        return Card(title: "Hydration", trailing: "\(d.water.r0) ml") {
            HStack {
                Bar(fraction: d.water / 2500, colour: Theme.protein)
                Button("+250 ml") { Task { await journal.log("water", amount: 250) } }.buttonStyle(.bordered)
            }
        }
    }

    private var weekCard: some View {
        Card(title: "Last 7 days") {
            Chart {
                ForEach(model.history.suffix(7)) { d in
                    if let r = d.recovery { BarMark(x: .value("Day", d.day, unit: .day), y: .value("Recovery", r)).foregroundStyle(Theme.band(r)).cornerRadius(4) }
                    if let st = d.strain { LineMark(x: .value("Day", d.day, unit: .day), y: .value("Strain", st)).foregroundStyle(Theme.strain).symbol(.circle) }
                }
            }
            .chartYScale(domain: 0...100)
            .frame(height: 120)
            HStack(spacing: 12) {
                Label("Recovery", systemImage: "square.fill").foregroundStyle(Theme.recovery)
                Label("Strain", systemImage: "circle.fill").foregroundStyle(Theme.strain)
            }
            .font(.caption2)
        }
    }

    private func stat(_ label: String, _ value: String, _ icon: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Image(systemName: icon).foregroundStyle(Theme.dim).font(.caption)
            Text(value).font(.headline).monospacedDigit()
            Text(label).font(.caption2).foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func macro(_ label: String, _ v: Double, _ target: Double, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(label) \(v.r0) g").font(.caption)
            Bar(fraction: v / max(1, target), colour: c, height: 6)
        }
    }
}
