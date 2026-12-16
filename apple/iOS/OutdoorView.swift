import SwiftUI
import MapKit
import Charts
import HealthKit

/// Outdoor walks, runs and rides from Apple Health (recorded with Pulse on the watch, or any other app
/// that saves a route): the route coloured by heart rate, pace or height, stage-by-stage vitals and charts.
struct OutdoorListView: View {
    @State private var workouts: [HKWorkout] = []
    @State private var loading = true
    var body: some View {
        List {
            Section {
                Text("Start a walk, run or ride on your Apple Watch: open Pulse and swipe to Outdoor. It records GPS, heart rate, steps and more, and appears here with the map.")
                    .font(.footnote).foregroundStyle(Theme.dim)
            }
            if loading { ProgressView() }
            ForEach(workouts, id: \.uuid) { w in
                NavigationLink { OutdoorDetailView(workout: w) } label: { OutdoorRow(workout: w) }
            }
            if !loading && workouts.isEmpty { Text("No outdoor walks, runs or rides in Apple Health yet.").foregroundStyle(Theme.dim) }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle("Outdoor")
        .task {
            try? await HealthStore.shared.requestAuthorization()
            workouts = await HealthStore.shared.outdoorWorkouts()
            loading = false
        }
        .refreshable { workouts = await HealthStore.shared.outdoorWorkouts() }
    }
}

private struct OutdoorRow: View {
    var workout: HKWorkout
    var body: some View {
        let sport = OutdoorSport(workout.workoutActivityType) ?? .walk
        let km = (workout.statistics(for: sport.distanceType)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0) / 1000
        HStack {
            Image(systemName: sport.icon).foregroundStyle(Theme.recovery).frame(width: 28)
            VStack(alignment: .leading) {
                Text(workout.metadata?["PulseName"] as? String ?? Outdoor.defaultName(sport, workout.startDate)).font(.headline)
                Text(workout.startDate.formatted(date: .abbreviated, time: .shortened) + " · " + workout.sourceRevision.source.name).font(.caption).foregroundStyle(Theme.dim)
            }
            Spacer()
            VStack(alignment: .trailing) {
                Text(String(format: "%.2f km", km)).monospacedDigit()
                Text(Outdoor.clock(workout.duration)).font(.caption).foregroundStyle(Theme.dim).monospacedDigit()
            }
        }
    }
}

struct OutdoorDetailView: View {
    var workout: HKWorkout
    enum ColourBy: String, CaseIterable, Identifiable { case hr = "Heart rate", pace = "Pace", height = "Height", plain = "Plain"; var id: String { rawValue } }
    @State private var points: [OutdoorPoint] = []
    @State private var loading = true
    @State private var colourBy: ColourBy = .hr
    @State private var stageSize: StageSize = .km
    @State private var selected: OutdoorStage?
    @State private var hover: Date?
    @State private var sendMsg = ""
    @State private var camera: MapCameraPosition = .automatic

    private var sport: OutdoorSport { OutdoorSport(workout.workoutActivityType) ?? .walk }
    private var name: String { workout.metadata?["PulseName"] as? String ?? Outdoor.defaultName(sport, workout.startDate) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(workout.startDate.formatted(date: .complete, time: .shortened)).font(.footnote).foregroundStyle(Theme.dim)
                statsCard
                if loading { ProgressView("Loading the route…").frame(maxWidth: .infinity) }
                else if points.isEmpty { Card { Text("This workout has no GPS route in Apple Health.").foregroundStyle(Theme.dim) } }
                else {
                    mapCard
                    stagesCard
                    chartsCard
                    if Settings.connected {
                        Button { Task { await send() } } label: { Label("Send to my web History", systemImage: "arrow.up.circle") }
                        if !sendMsg.isEmpty { Text(sendMsg).font(.footnote).foregroundStyle(Theme.dim) }
                    }
                }
            }
            .padding()
        }
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle(name)
        .task {
            points = await HealthStore.shared.outdoorPoints(workout)
            colourBy = points.contains { $0.hr != nil } ? .hr : .pace
            loading = false
        }
    }

    // MARK: Numbers

    private var statsCard: some View {
        let dist = points.last?.dist ?? (workout.statistics(for: sport.distanceType)?.sumQuantity()?.doubleValue(for: .meter()) ?? 0)
        let kcal = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        let hr = points.compactMap(\.hr)
        let up = Outdoor.stages(points, by: .km).reduce(0) { $0 + $1.up }
        let steps = points.last?.steps.flatMap { l in points.first?.steps.map { l - $0 } }
        return Card {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 10) {
                GridRow { stat("Distance", String(format: "%.2f km", dist / 1000)); stat("Time", Outdoor.clock(workout.duration)) }
                GridRow {
                    if sport == .ride { stat("Avg speed", String(format: "%.1f km/h", workout.duration > 0 ? dist / workout.duration * 3.6 : 0)) }
                    else { stat("Avg pace", "\(Outdoor.pace(dist > 0 ? workout.duration / dist * 1000 : 0)) /km") }
                    stat("Calories", kcal.map { "\($0.r0) kcal" } ?? "–")
                }
                GridRow { stat("Heart rate", hr.isEmpty ? "–" : "\((hr.reduce(0, +) / Double(hr.count)).r0) avg · \(hr.max()!.r0) max"); stat("Climb", "\(up.r0) m") }
                if sport != .ride, let steps { GridRow { stat("Steps", steps.r0); stat("Cadence", points.compactMap(\.cad).isEmpty ? "–" : "\((points.compactMap(\.cad).reduce(0, +) / Double(points.compactMap(\.cad).count)).r0) /min") } }
            }
        }
    }
    private func stat(_ t: String, _ v: String) -> some View {
        VStack(alignment: .leading, spacing: 2) { Text(t.uppercased()).font(.caption2).foregroundStyle(Theme.dim); Text(v).font(.headline).monospacedDigit() }
    }

    // MARK: Map

    private func value(_ p: OutdoorPoint) -> Double? {
        switch colourBy { case .hr: p.hr; case .pace: p.speed > 0.3 ? p.speed : nil; case .height: p.alt; case .plain: nil }
    }
    private var segments: [(id: Int, coords: [CLLocationCoordinate2D], colour: Color)] {
        let vals = points.compactMap(value).sorted()
        let lo = vals.isEmpty ? 0 : vals[Int(Double(vals.count) * 0.05)], hi = vals.isEmpty ? 1 : vals[min(vals.count - 1, Int(Double(vals.count) * 0.95))]
        let step = max(1, points.count / 300)
        var out: [(Int, [CLLocationCoordinate2D], Color)] = []
        var i = 0
        while i < points.count - 1 {
            let chunk = points[i...min(points.count - 1, i + step)]
            let coords = chunk.compactMap(\.coordinate)
            if coords.count > 1 { out.append((i, coords, value(points[i]).map { heat($0, lo, hi) } ?? Theme.strain)) }
            i += step
        }
        return out
    }
    private var mapCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker("Colour", selection: $colourBy) { ForEach(ColourBy.allCases) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented)
            let hoverPoint = hover.flatMap { h in points.min { abs($0.t.timeIntervalSince(h)) < abs($1.t.timeIntervalSince(h)) } }
            Map(position: $camera) {
                ForEach(segments, id: \.id) { s in MapPolyline(coordinates: s.coords).stroke(s.colour, style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round)) }
                if let sel = selected { MapPolyline(coordinates: points[sel.from...sel.to].compactMap(\.coordinate)).stroke(.white.opacity(0.8), lineWidth: 9) }
                if let s = points.first?.coordinate { Annotation("Start", coordinate: s) { Circle().fill(.green).frame(width: 12, height: 12).overlay(Circle().stroke(.white, lineWidth: 2)) } }
                if let e = points.last?.coordinate { Annotation("Finish", coordinate: e) { Circle().fill(.red).frame(width: 12, height: 12).overlay(Circle().stroke(.white, lineWidth: 2)) } }
                ForEach(Outdoor.stages(points, by: stageSize).filter { !$0.partial }) { st in
                    if let c = points[st.to].coordinate {
                        Annotation("", coordinate: c) { Text("\(st.n)").font(.caption2.bold()).padding(3).background(Circle().fill(.black)).foregroundStyle(.white) }
                    }
                }
                if let c = hoverPoint?.coordinate { Annotation("", coordinate: c) { Circle().fill(.blue).frame(width: 14, height: 14).overlay(Circle().stroke(.white, lineWidth: 3)) } }
            }
            .mapStyle(.standard(elevation: .realistic, pointsOfInterest: .excludingAll))
            .frame(height: 320)
            .clipShape(RoundedRectangle(cornerRadius: 18))
            if colourBy != .plain {
                HStack {
                    Text(colourBy == .pace ? "slower" : "lower")
                    LinearGradient(colors: [heat(0, 0, 1), heat(0.33, 0, 1), heat(0.66, 0, 1), heat(1, 0, 1)], startPoint: .leading, endPoint: .trailing).frame(width: 140, height: 6).clipShape(Capsule())
                    Text(colourBy == .pace ? "faster" : "higher")
                }
                .font(.caption2).foregroundStyle(Theme.dim)
            }
        }
    }

    // MARK: Stages

    private var stagesCard: some View {
        let stages = Outdoor.stages(points, by: stageSize)
        let full = stages.filter { !$0.partial && $0.distance > 0 }
        let fastest = full.count > 1 ? full.min { $0.paceSPerKm < $1.paceSPerKm }?.n : nil
        return Card(title: "Stages") {
            Picker("Stages", selection: $stageSize) {
                ForEach(StageSize.allCases.filter { $0 != .steps || points.contains { $0.steps != nil } }) { Text($0.label).tag($0) }
            }
            .onChange(of: stageSize) { _, _ in selected = nil }
            ForEach(stages) { s in
                Button { selected = selected == s ? nil : s; if let sel = selected { zoom(to: sel) } else { camera = .automatic } } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text(s.label + (fastest == s.n ? " ⭐" : "")).font(.subheadline.bold())
                            Spacer()
                            Text(sport == .ride ? "\(s.speedKmh.r1) km/h" : "\(Outdoor.pace(s.paceSPerKm)) /km").monospacedDigit()
                            Text(Outdoor.clock(s.duration)).foregroundStyle(Theme.dim).monospacedDigit()
                        }
                        HStack(spacing: 12) {
                            if let h = s.avgHr { Label("\(h.r0) / \(s.maxHr?.r0 ?? "–")", systemImage: "heart.fill").foregroundStyle(.red) }
                            if let st = s.steps { Label(st.r0, systemImage: "shoeprints.fill") }
                            if let c = s.cadence { Text("\(c.r0) \(sport == .ride ? "rpm" : "/min")") }
                            if let p = s.power { Text("\(p.r0) W") }
                            Text("↑\(s.up.r0) ↓\(s.down.r0) m")
                        }
                        .font(.caption).foregroundStyle(Theme.dim)
                    }
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: 10).fill(selected == s ? Theme.cardHi : .clear))
                }
                .buttonStyle(.plain)
            }
        }
    }
    private func zoom(to s: OutdoorStage) {
        let c = points[s.from...s.to].compactMap(\.coordinate)
        guard let minLat = c.map(\.latitude).min(), let maxLat = c.map(\.latitude).max(), let minLon = c.map(\.longitude).min(), let maxLon = c.map(\.longitude).max() else { return }
        camera = .region(MKCoordinateRegion(center: .init(latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2),
                                            span: .init(latitudeDelta: max(0.003, (maxLat - minLat) * 1.6), longitudeDelta: max(0.003, (maxLon - minLon) * 1.6))))
    }

    // MARK: Charts (drag to move the marker on the map)

    private var chartsCard: some View {
        Card(title: "Through the session") {
            if points.contains(where: { $0.hr != nil }) { chart("Heart rate", "bpm", .red) { $0.hr } }
            if sport == .ride { chart("Speed", "km/h", Theme.protein) { $0.speed * 3.6 } }
            else { chart("Pace", "min/km", Theme.protein) { $0.speed > 0.5 ? min(20, 1000 / $0.speed / 60) : nil } }
            if points.contains(where: { $0.alt != nil }) { chart("Height", "m", .gray) { $0.alt } }
            if points.contains(where: { $0.cad != nil }) { chart("Cadence", sport == .ride ? "rpm" : "steps/min", Theme.sleep) { $0.cad } }
            if points.contains(where: { $0.power != nil }) { chart("Power", "W", Theme.stress) { $0.power } }
        }
    }
    private func chart(_ title: String, _ unit: String, _ colour: Color, _ f: @escaping (OutdoorPoint) -> Double?) -> some View {
        let step = max(1, points.count / 400)
        let data = stride(from: 0, to: points.count, by: step).compactMap { i in f(points[i]).map { (t: points[i].t, v: $0) } }
        let hv = hover.flatMap { h in data.min { abs($0.t.timeIntervalSince(h)) < abs($1.t.timeIntervalSince(h)) } }
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).font(.subheadline.bold())
                Spacer()
                if let hv { Text("\(hv.v.r1) \(unit)").font(.caption).monospacedDigit() }
            }
            Chart {
                ForEach(data, id: \.t) { d in LineMark(x: .value("Time", d.t), y: .value(title, d.v)).foregroundStyle(colour) }
                if let hv { RuleMark(x: .value("Time", hv.t)).foregroundStyle(.white.opacity(0.4)) }
            }
            .chartXSelection(value: $hover)
            .chartXAxis(.hidden)
            .chartYScale(domain: .automatic(includesZero: false))
            .frame(height: 90)
        }
    }

    private func send() async {
        sendMsg = "Sending…"
        do {
            try await Outdoor.upload(sport: sport, name: name, points: points, moving: workout.duration,
                                     kcal: workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()))
            sendMsg = "Sent. It's in History on the web app."
        } catch { sendMsg = error.localizedDescription }
    }
}

/// Blue → green → yellow → red for a value between lo and hi.
func heat(_ v: Double, _ lo: Double, _ hi: Double) -> Color {
    let f = hi > lo ? max(0, min(1, (v - lo) / (hi - lo))) : 0.5
    let stops: [(Double, Double, Double)] = [(0.23, 0.51, 0.96), (0.13, 0.77, 0.37), (0.98, 0.80, 0.08), (0.94, 0.27, 0.27)]
    let x = f * Double(stops.count - 1), i = min(stops.count - 2, Int(x)), k = x - Double(i)
    let a = stops[i], b = stops[i + 1]
    return Color(red: a.0 + (b.0 - a.0) * k, green: a.1 + (b.1 - a.1) * k, blue: a.2 + (b.2 - a.2) * k)
}
