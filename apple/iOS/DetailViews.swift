import SwiftUI
import Charts

private struct Header: View {
    var title: String; var value: Double?; var colour: Color; var subtitle: String
    var body: some View {
        VStack(spacing: 10) {
            ScoreRing(value: value ?? 0, colour: colour, lineWidth: 14, label: value.map { "\(Int($0.rounded()))" } ?? "–", caption: title)
                .frame(width: 170, height: 170)
            Text(subtitle).font(.subheadline).foregroundStyle(Theme.dim).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }
}

private struct PartsCard: View {
    var parts: [ScorePart]; var colour: Color
    var body: some View {
        Card(title: "What went into it") {
            ForEach(parts) { p in
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Text(p.label).font(.subheadline.weight(.semibold)); Spacer(); Text(p.note).font(.caption).foregroundStyle(Theme.dim) }
                    Bar(fraction: p.score / 100, colour: colour, height: 6)
                }
            }
        }
    }
}

private struct TrendCard: View {
    var title: String
    var points: [(Date, Double)]
    var colour: Color
    var domain: ClosedRange<Double>? = 0...100
    var unit = ""
    var body: some View {
        let pts = points.map { Vital.Point(date: $0.0, value: $0.1) }
        Card(title: title, trailing: pts.isEmpty ? nil : "avg \(Int((pts.map(\.value).reduce(0, +) / Double(pts.count)).rounded()))\(unit)") {
            Chart(pts, id: \.date) { p in
                BarMark(x: .value("Day", p.date, unit: .day), y: .value(title, p.value)).foregroundStyle(colour.gradient).cornerRadius(3)
            }
            .chartYScale(domain: domain ?? 0...(max(1, pts.map(\.value).max() ?? 1) * 1.15))
            .frame(height: 140)
        }
    }
}

struct RecoveryDetail: View {
    @State private var model = HealthModel.shared
    var body: some View {
        let s = model.scores
        ScrollView {
            VStack(spacing: 14) {
                Header(title: "Recovery", value: s.recovery, colour: Theme.band(s.recovery ?? 50),
                       subtitle: s.recovery == nil ? "Needs HRV and resting heart rate from a night wearing your watch." : "How ready your body is to take on strain today, against your own 30-day baseline.")
                if !s.recoveryParts.isEmpty { PartsCard(parts: s.recoveryParts, colour: Theme.recovery) }
                TrendCard(title: "Recovery, 30 days", points: model.history.compactMap { d in d.recovery.map { (d.day, $0) } }, colour: Theme.recovery)
                Card(title: "Today's strain target") {
                    Text("\(Int(s.strainTarget.lowerBound))-\(Int(s.strainTarget.upperBound))").font(.title.bold()).foregroundStyle(Theme.strain)
                    Text("Higher recovery means your body can absorb more training today.").font(.footnote).foregroundStyle(Theme.dim)
                }
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Recovery")
    }
}

struct SleepDetail: View {
    @State private var model = HealthModel.shared
    var body: some View {
        let s = model.scores
        ScrollView {
            VStack(spacing: 14) {
                Header(title: "Sleep", value: s.sleep, colour: Theme.sleep,
                       subtitle: model.night.map { "\(hoursMinutes($0.asleepH)) asleep · \($0.start.formatted(date: .omitted, time: .shortened)) to \($0.end.formatted(date: .omitted, time: .shortened))" } ?? "No sleep recorded last night.")
                if let n = model.night {
                    Card(title: "Stages") {
                        Chart(n.stages, id: \.start) { st in
                            RectangleMark(xStart: .value("Start", st.start), xEnd: .value("End", st.end), y: .value("Stage", label(st.kind)))
                                .foregroundStyle(colour(st.kind))
                        }
                        .chartYScale(domain: ["Awake", "REM", "Core", "Deep"])
                        .frame(height: 150)
                        HStack {
                            stage("Deep", n.deepH, Theme.sleep)
                            stage("REM", n.remH, Theme.energy)
                            stage("Core", n.coreH, Theme.protein)
                            stage("Awake", n.awakeH, Theme.stress)
                        }
                    }
                }
                if !s.sleepParts.isEmpty { PartsCard(parts: s.sleepParts, colour: Theme.sleep) }
                Card(title: "Sleep need tonight") {
                    Text(hoursMinutes(s.sleepNeedH)).font(.title.bold()).foregroundStyle(Theme.sleep)
                    Text("A 7.5 hour base plus extra after a high-strain day.").font(.footnote).foregroundStyle(Theme.dim)
                }
                TrendCard(title: "Hours asleep, 30 days", points: model.history.compactMap { d in d.sleepH.map { (d.day, $0) } }, colour: Theme.sleep, domain: 0...10, unit: "h")
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Sleep")
    }
    private func label(_ k: SleepNight.Kind) -> String { switch k { case .awake: "Awake"; case .rem: "REM"; case .deep: "Deep"; default: "Core" } }
    private func colour(_ k: SleepNight.Kind) -> Color { switch k { case .awake: Theme.stress; case .rem: Theme.energy; case .deep: Theme.sleep; default: Theme.protein } }
    private func stage(_ t: String, _ h: Double, _ c: Color) -> some View {
        VStack(alignment: .leading) { Text(t).font(.caption2).foregroundStyle(c); Text(hoursMinutes(h)).font(.caption.monospacedDigit()) }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct StrainDetail: View {
    @State private var model = HealthModel.shared
    var body: some View {
        let s = model.scores
        ScrollView {
            VStack(spacing: 14) {
                Header(title: "Strain", value: s.strain, colour: Theme.strain, subtitle: "Cardio load from time in heart-rate zones today. Target \(Int(s.strainTarget.lowerBound))-\(Int(s.strainTarget.upperBound)).")
                Card(title: "Heart rate today", trailing: "max ≈ \(Int(model.maxHR)) bpm") {
                    Chart(model.heartToday, id: \.date) { p in
                        LineMark(x: .value("Time", p.date), y: .value("bpm", p.value)).foregroundStyle(Theme.strain.gradient).interpolationMethod(.monotone)
                    }
                    .frame(height: 140)
                }
                Card(title: "Time in zones") {
                    ForEach(0..<5, id: \.self) { z in
                        HStack {
                            Text("Zone \(z + 1)").font(.caption).frame(width: 52, alignment: .leading)
                            Bar(fraction: s.zoneMinutes[z] / max(1, s.zoneMinutes.max() ?? 1), colour: Theme.strain.opacity(0.4 + Double(z) * 0.15))
                            Text("\(Int(s.zoneMinutes[z].rounded())) min").font(.caption.monospacedDigit()).frame(width: 56, alignment: .trailing)
                        }
                    }
                }
                Card(title: "Workouts, 30 days") {
                    if model.workouts.isEmpty { Text("No workouts in Apple Health.").font(.footnote).foregroundStyle(Theme.dim) }
                    ForEach(model.workouts.prefix(15), id: \.uuid) { w in
                        HStack {
                            Image(systemName: workoutIcon(w.workoutActivityType)).foregroundStyle(Theme.strain).frame(width: 24)
                            VStack(alignment: .leading) {
                                Text(w.workoutActivityType.name).font(.subheadline)
                                Text(w.startDate.formatted(date: .abbreviated, time: .shortened)).font(.caption2).foregroundStyle(Theme.dim)
                            }
                            Spacer()
                            Text("\(Int(w.duration / 60)) min").font(.subheadline.monospacedDigit())
                        }
                    }
                }
                TrendCard(title: "Strain, 30 days", points: model.history.compactMap { d in d.strain.map { (d.day, $0) } }, colour: Theme.strain)
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Strain")
    }
}

struct BiologyView: View {
    @State private var model = HealthModel.shared
    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                if model.vitals.isEmpty { Card { Text("No vitals in Apple Health yet.").foregroundStyle(Theme.dim) } }
                ForEach(model.vitals) { v in
                    NavigationLink { VitalDetail(vital: v) } label: { VitalRow(vital: v) }.buttonStyle(.plain)
                }
                NavigationLink { HassView() } label: {
                    Card { HStack { Image(systemName: "house.fill"); Text("Garmin, Withings and Hume via Home Assistant"); Spacer(); Image(systemName: "chevron.right").foregroundStyle(Theme.dim) }.font(.subheadline) }
                }
                .buttonStyle(.plain)
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Biology")
        .refreshable { await model.refresh() }
    }
}

struct VitalRow: View {
    var vital: Vital
    var body: some View {
        Card {
            HStack(spacing: 12) {
                Image(systemName: vital.icon).foregroundStyle(statusColour).frame(width: 26)
                VStack(alignment: .leading, spacing: 2) {
                    Text(vital.label).font(.subheadline)
                    Text(vital.status).font(.caption2).foregroundStyle(statusColour)
                }
                Spacer()
                Chart(vital.series.suffix(14), id: \.date) { p in LineMark(x: .value("d", p.date), y: .value("v", p.value)).foregroundStyle(statusColour) }
                    .chartXAxis(.hidden).chartYAxis(.hidden).chartYScale(domain: .automatic(includesZero: false))
                    .frame(width: 70, height: 30)
                Text(vital.today.map { fmt($0) } ?? "–").font(.headline.monospacedDigit()).frame(minWidth: 54, alignment: .trailing)
                Text(vital.unit).font(.caption2).foregroundStyle(Theme.dim)
            }
        }
    }
    private func fmt(_ v: Double) -> String { abs(v) >= 100 ? v.r0 : v.r1 }
    private var statusColour: Color {
        switch vital.status {
        case "Normal": Theme.recovery
        case "Learning": Theme.dim
        case "Above usual": vital.better == .up ? Theme.recovery : vital.better == .down ? Theme.stress : Theme.energy
        default: vital.better == .down ? Theme.recovery : vital.better == .up ? Theme.stress : Theme.energy
        }
    }
}

struct VitalDetail: View {
    var vital: Vital
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Card(title: vital.label, trailing: vital.baseline.map { "usual \($0.r1) \(vital.unit)" }) {
                    Chart {
                        if let b = vital.baseline, let first = vital.series.first?.date, let last = vital.series.last?.date {
                            RectangleMark(xStart: .value("from", first), xEnd: .value("to", last), yStart: .value("lo", b * 0.92), yEnd: .value("hi", b * 1.08)).foregroundStyle(Theme.recovery.opacity(0.12))
                        }
                        ForEach(vital.series, id: \.date) { p in
                            LineMark(x: .value("Day", p.date), y: .value(vital.label, p.value)).foregroundStyle(Theme.energy).interpolationMethod(.monotone)
                            PointMark(x: .value("Day", p.date), y: .value(vital.label, p.value)).foregroundStyle(Theme.energy).symbolSize(14)
                        }
                    }
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(height: 240)
                    Text("The shaded band is your usual range (your median ± 8%).").font(.caption).foregroundStyle(Theme.dim)
                }
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle(vital.label)
    }
}
