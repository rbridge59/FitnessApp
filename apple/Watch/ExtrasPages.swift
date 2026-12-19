import SwiftUI

/// Fasting on the wrist: a ring that counts up, start with your usual target, end with one tap.
struct FastingWatchPage: View {
    @State private var store = FastingStore.shared
    var body: some View {
        VStack(spacing: 6) {
            if let c = store.status?.current {
                TimelineView(.periodic(from: .now, by: 60)) { ctx in
                    let h = ctx.date.timeIntervalSince(c.startDate) / 3600
                    VStack(spacing: 4) {
                        ScoreRing(value: min(100, h / c.targetH * 100), colour: Theme.energy, lineWidth: 7, label: hoursText(h)).frame(width: 90, height: 90)
                        Text(fastStages.last { h >= $0.from }?.label ?? "").font(.caption2).foregroundStyle(Theme.dim)
                    }
                }
                Button("End fast") { Task { await store.stop() } }.tint(Theme.energy)
            } else {
                Text("Not fasting").font(.headline)
                let t = store.status?.targetH ?? 16
                Button("Start \(Int(t)) h fast") { Task { await store.start(hours: t) } }.tint(Theme.energy)
                if let s = store.status, s.streak > 0 { Text("\(s.streak) day streak").font(.caption2).foregroundStyle(Theme.dim) }
            }
            if !store.error.isEmpty { Text(store.error).font(.caption2).foregroundStyle(.orange).lineLimit(2) }
        }
        .containerBackground(Theme.energy.gradient.opacity(0.2), for: .tabView)
        .navigationTitle("Fasting")
        .task { await store.load() }
    }
}

/// Today's doses with a Take button each.
struct MedsWatchPage: View {
    @State private var store = MedsStore.shared
    var body: some View {
        List {
            let doses = store.view?.today ?? []
            if doses.isEmpty { Text(store.error.isEmpty ? "Nothing to take today." : store.error).font(.footnote) }
            ForEach(doses) { d in
                HStack {
                    VStack(alignment: .leading) { Text(d.name).lineLimit(1); Text(d.time).font(.caption2).foregroundStyle(Theme.dim) }
                    Spacer()
                    if d.state == "taken" { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.recovery) }
                    else if d.state == "skipped" { Image(systemName: "minus.circle").foregroundStyle(Theme.dim) }
                    else { Button { Task { await store.log(d, taken: true) } } label: { Image(systemName: "checkmark") }.tint(d.state == "missed" ? .orange : Theme.energy).frame(width: 40) }
                }
            }
        }
        .containerBackground(Theme.protein.gradient.opacity(0.2), for: .tabView)
        .navigationTitle("Medicines")
        .task { await store.load() }
    }
}
