import SwiftUI
import WidgetKit

// Fasting timer for the Lock Screen, Home Screen and watch faces. The app writes the running fast to
// the shared app group; the widget counts on its own from the start time, so it needs no network.

struct FastEntry: TimelineEntry {
    var date: Date
    var start: Date?
    var targetH: Double
    var hours: Double { start.map { max(0, date.timeIntervalSince($0) / 3600) } ?? 0 }
    var fraction: Double { start == nil ? 0 : min(1, hours / targetH) }
    var ends: Date? { start?.addingTimeInterval(targetH * 3600) }
}

struct FastProvider: TimelineProvider {
    private func read(_ d: Date) -> FastEntry {
        let g = UserDefaults(suiteName: "group.uk.co.russellbridge.pulse")
        let start = g?.object(forKey: "fast.start") != nil ? Date(timeIntervalSince1970: g!.double(forKey: "fast.start")) : nil
        return FastEntry(date: d, start: start, targetH: max(1, g?.double(forKey: "fast.target") ?? 16))
    }
    func placeholder(in context: Context) -> FastEntry { FastEntry(date: .now, start: .now.addingTimeInterval(-11 * 3600), targetH: 16) }
    func getSnapshot(in context: Context, completion: @escaping (FastEntry) -> Void) { completion(context.isPreview ? placeholder(in: context) : read(.now)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<FastEntry>) -> Void) {
        let now = Date.now
        // One entry every 15 minutes for the next 12 hours keeps the ring moving.
        let entries = (0..<48).map { read(now.addingTimeInterval(Double($0) * 900)) }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

private let fastColour = Color(red: 0.20, green: 0.80, blue: 0.86)

struct FastingWidgetView: View {
    var entry: FastEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        Group {
            switch family {
            case .accessoryCircular:
                Gauge(value: entry.fraction) { Image(systemName: "timer") } currentValueLabel: { Text(entry.start == nil ? "–" : "\(Int(entry.hours))h") }
                    .gaugeStyle(.accessoryCircularCapacity).tint(fastColour)
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Label("Fasting", systemImage: "timer").font(.headline)
                    if let s = entry.start, let e = entry.ends {
                        Text(timerInterval: s...Date.distantFuture, countsDown: false).monospacedDigit()
                        Text(entry.hours >= entry.targetH ? "Target reached" : "Ends \(e.formatted(date: .omitted, time: .shortened))").font(.caption)
                    } else { Text("Not fasting").font(.caption) }
                }
            case .accessoryInline:
                Text(entry.start == nil ? "Not fasting" : "Fasting \(Int(entry.hours))h of \(Int(entry.targetH))h")
            #if os(watchOS)
            case .accessoryCorner:
                Text(entry.start == nil ? "–" : "\(Int(entry.hours))h").widgetLabel { Gauge(value: entry.fraction) { Text("Fast") }.tint(fastColour) }
            #endif
            default:
                VStack(alignment: .leading, spacing: 6) {
                    Label("Fasting", systemImage: "timer").font(.caption.bold()).foregroundStyle(fastColour)
                    if let s = entry.start {
                        Text(timerInterval: s...Date.distantFuture, countsDown: false).font(.title2.bold()).monospacedDigit()
                        ProgressView(value: entry.fraction).tint(fastColour)
                        Text("of \(Int(entry.targetH)) hours").font(.caption).foregroundStyle(.secondary)
                    } else { Text("Not fasting").font(.headline); Text("Start one in Pulse").font(.caption).foregroundStyle(.secondary) }
                }
            }
        }
        .containerBackground(for: .widget) { Color.black }
        .widgetURL(URL(string: "pulse://fasting"))
    }
}

struct FastingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "fasting", provider: FastProvider()) { FastingWidgetView(entry: $0) }
            .configurationDisplayName("Fasting")
            .description("How long you've been fasting.")
            #if os(watchOS)
            .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
            #else
            .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
            #endif
    }
}
