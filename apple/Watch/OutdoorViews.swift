import SwiftUI
import MapKit

/// First page of the watch app: start a walk, run or ride.
struct OutdoorStartPage: View {
    @State private var rec = OutdoorRecorder.shared
    var body: some View {
        VStack(spacing: 6) {
            ForEach(OutdoorSport.allCases) { s in
                Button { Task { await rec.start(s) } } label: {
                    Label(s.name, systemImage: s.icon).font(.headline).frame(maxWidth: .infinity, alignment: .leading)
                }
                .tint(Theme.recovery)
            }
            if !rec.error.isEmpty { Text(rec.error).font(.caption2).foregroundStyle(.orange) }
        }
        .containerBackground(Theme.recovery.gradient.opacity(0.25), for: .tabView)
        .navigationTitle("Outdoor")
    }
}

/// While recording: controls, numbers, map and stages, swiping left and right.
struct OutdoorLiveView: View {
    @State private var rec = OutdoorRecorder.shared
    @State private var page = 1
    var body: some View {
        if rec.state == .done || rec.state == .saving { OutdoorSummaryView() }
        else {
            TabView(selection: $page) {
                controls.tag(0)
                metrics.tag(1)
                map.tag(2)
                stages.tag(3)
            }
            .tabViewStyle(.page)
        }
    }

    private var controls: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button { rec.end() } label: { Image(systemName: "xmark").font(.title2) }.tint(.red)
                if rec.state == .paused {
                    Button { rec.resume() } label: { Image(systemName: "play.fill").font(.title2) }.tint(Theme.recovery)
                } else {
                    Button { rec.pause() } label: { Image(systemName: "pause.fill").font(.title2) }.tint(Theme.stress)
                }
            }
            Text(rec.state == .paused ? "Paused" : "End or pause").font(.caption2).foregroundStyle(Theme.dim)
        }
    }

    private var metrics: some View {
        let pace = rec.speed > 0.3 ? 1000 / rec.speed : 0
        let avgPace = rec.distance > 20 ? rec.elapsed / (rec.distance / 1000) : 0
        return VStack(alignment: .leading, spacing: 1) {
            HStack {
                Image(systemName: rec.sport.icon).foregroundStyle(Theme.recovery)
                if rec.state == .paused { Text("PAUSED").font(.caption2.bold()).foregroundStyle(Theme.stress) }
                Spacer()
                if let a = rec.gpsAccuracy, a > 30 { Image(systemName: "location.slash").foregroundStyle(.orange) }
            }
            Text(Outdoor.clock(rec.elapsed)).font(.system(.title2, design: .rounded).weight(.semibold)).monospacedDigit().foregroundStyle(Theme.stress)
            Text(String(format: "%.2f km", rec.distance / 1000)).font(.system(.title3, design: .rounded)).monospacedDigit()
            if rec.sport == .ride {
                Text(String(format: "%.1f km/h", rec.speed * 3.6)).font(.system(.body, design: .rounded)).monospacedDigit()
            } else {
                Text("\(Outdoor.pace(pace)) /km · avg \(Outdoor.pace(avgPace))").font(.system(.footnote, design: .rounded)).monospacedDigit()
            }
            HStack {
                Label(rec.heartRate.map { $0.r0 } ?? "–", systemImage: "heart.fill").foregroundStyle(.red)
                Spacer()
                if rec.sport == .ride { Text(rec.cadence.map { "\($0.r0) rpm" } ?? "") }
                else { Label(rec.steps.map { $0.r0 } ?? "–", systemImage: "shoeprints.fill") }
            }
            .font(.system(.footnote, design: .rounded)).monospacedDigit()
            HStack {
                Text("\(rec.kcal.r0) kcal").foregroundStyle(Theme.strain)
                Spacer()
                if let s = rec.lastStage { Text("km \(s.n): \(rec.sport == .ride ? s.speedKmh.r1 : Outdoor.pace(s.paceSPerKm))").foregroundStyle(Theme.dim) }
            }
            .font(.caption2).monospacedDigit()
        }
        .padding(.horizontal, 4)
    }

    private var map: some View {
        Map(initialPosition: .userLocation(fallback: .automatic)) {
            MapPolyline(coordinates: rec.coordinates).stroke(Theme.strain, lineWidth: 4)
            UserAnnotation()
        }
        .mapStyle(.standard(pointsOfInterest: .excludingAll))
    }

    private var stages: some View {
        List {
            ForEach(rec.stages.reversed()) { s in StageRow(stage: s, ride: rec.sport == .ride) }
            if rec.stages.isEmpty { Text("Your km stages appear here.").font(.footnote).foregroundStyle(Theme.dim) }
        }
    }
}

struct StageRow: View {
    var stage: OutdoorStage
    var ride: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(stage.label).font(.headline)
                Spacer()
                Text(ride ? "\(stage.speedKmh.r1) km/h" : "\(Outdoor.pace(stage.paceSPerKm)) /km").monospacedDigit()
            }
            HStack(spacing: 8) {
                if let h = stage.avgHr { Label(h.r0, systemImage: "heart.fill").foregroundStyle(.red) }
                if let s = stage.steps { Label(s.r0, systemImage: "shoeprints.fill") }
                Text("↑\(stage.up.r0) m")
            }
            .font(.caption2).foregroundStyle(Theme.dim)
        }
    }
}

struct OutdoorSummaryView: View {
    @State private var rec = OutdoorRecorder.shared
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if rec.state == .saving { ProgressView("Saving…") }
                else {
                    Label("\(rec.sport.name) saved", systemImage: "checkmark.circle.fill").foregroundStyle(Theme.recovery).font(.headline)
                    Text(String(format: "%.2f km in %@", rec.distance / 1000, Outdoor.clock(rec.elapsed))).monospacedDigit()
                    let hrs = rec.points.compactMap(\.hr)
                    if !hrs.isEmpty { Text("Heart rate avg \((hrs.reduce(0, +) / Double(hrs.count)).r0), max \(hrs.max()!.r0)").font(.footnote) }
                    if let s = rec.points.last?.steps { Text("\(s.r0) steps").font(.footnote) }
                    Text("\(rec.kcal.r0) kcal").font(.footnote)
                    ForEach(rec.stages) { s in StageRow(stage: s, ride: rec.sport == .ride) }
                    Text("In Apple Health with the route. See the map in Pulse on your iPhone (More › Outdoor).").font(.caption2).foregroundStyle(Theme.dim)
                    if !rec.uploaded.isEmpty { Text(rec.uploaded).font(.caption2).foregroundStyle(Theme.dim) }
                    if !rec.error.isEmpty { Text(rec.error).font(.caption2).foregroundStyle(.orange) }
                    Button("Done") { rec.close() }.tint(Theme.recovery)
                }
            }
        }
    }
}
