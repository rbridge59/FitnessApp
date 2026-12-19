import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private let accent = Color(red: 1.0, green: 0.55, blue: 0.22)
private let dim = Color.white.opacity(0.6)

@main
struct PulseWidgets: WidgetBundle {
    var body: some Widget {
        StrengthLiveActivity()
        NextSessionWidget()
        FastingWidget()
    }
}

// MARK: Live Activity: Lock Screen and Dynamic Island during a strength session

struct StrengthLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: StrengthActivityAttributes.self) { ctx in
            LockScreenView(attrs: ctx.attributes, st: ctx.state)
                .padding(14)
                .activityBackgroundTint(Color.black.opacity(0.85))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { ctx in
            let st = ctx.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(st.exercise).font(.headline).lineLimit(1)
                        Text(st.setNumber > 0 ? "Set \(st.setNumber)/\(st.setCount) · \(st.target)" : "Exercise done").font(.caption).foregroundStyle(dim)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let r = st.restUntil, r > .now { Text(timerInterval: Date.now...r, countsDown: true).font(.title3.monospacedDigit()).foregroundStyle(accent).frame(width: 64) }
                }
                DynamicIslandExpandedRegion(.bottom) { Buttons(st: st) }
            } compactLeading: {
                Image(systemName: "dumbbell.fill").foregroundStyle(accent)
            } compactTrailing: {
                if let r = st.restUntil, r > .now { Text(timerInterval: Date.now...r, countsDown: true).monospacedDigit().frame(width: 44) }
                else { Text("\(st.done)/\(st.total)") }
            } minimal: {
                Image(systemName: "dumbbell.fill").foregroundStyle(accent)
            }
        }
    }
}

private struct LockScreenView: View {
    let attrs: StrengthActivityAttributes
    let st: StrengthActivityAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(attrs.planName): \(attrs.dayName)").font(.caption).foregroundStyle(dim)
                Spacer()
                Text("\(st.done)/\(st.total) sets · \(Int(st.volumeKg)) kg").font(.caption).foregroundStyle(dim)
            }
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(st.exercise).font(.headline).lineLimit(1)
                    Text(st.setNumber > 0 ? "Set \(st.setNumber) of \(st.setCount) · \(st.target)" : "Exercise done").font(.subheadline)
                    if let n = st.next { Text("Then: \(n)").font(.caption).foregroundStyle(dim).lineLimit(1) }
                }
                Spacer()
                if let r = st.restUntil, r > .now {
                    VStack(spacing: 0) {
                        Text(timerInterval: Date.now...r, countsDown: true).font(.system(size: 30, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(accent).multilineTextAlignment(.trailing)
                        Text("rest").font(.caption2).foregroundStyle(dim)
                    }
                    .frame(width: 90)
                }
            }
            ProgressView(value: Double(st.done), total: Double(max(1, st.total))).tint(accent)
            Buttons(st: st)
        }
        .foregroundStyle(.white)
    }
}

private struct Buttons: View {
    let st: StrengthActivityAttributes.ContentState
    var body: some View {
        HStack(spacing: 8) {
            if let r = st.restUntil, r > .now {
                Button(intent: SkipRestIntent()) { Label("Skip rest", systemImage: "forward.end.fill").frame(maxWidth: .infinity) }.tint(accent)
            } else if st.setNumber > 0 {
                Button(intent: LogSetIntent()) { Label("Log set", systemImage: "checkmark").frame(maxWidth: .infinity) }.tint(accent)
            }
            Button(intent: NextExerciseIntent()) { Label("Next", systemImage: "arrow.right").frame(maxWidth: .infinity) }.tint(.gray)
        }
        .font(.subheadline.bold())
        .buttonStyle(.borderedProminent)
    }
}

// MARK: Home Screen and Lock Screen widget: your next PT session

struct NextEntry: TimelineEntry { let date: Date; let info: NextSessionWidgetInfo? }

struct NextProvider: TimelineProvider {
    func placeholder(in context: Context) -> NextEntry { NextEntry(date: .now, info: .init(planName: "Upper / lower", dayName: "Lower", exercises: ["Back squat 3×5", "Leg press 3×8-12", "Romanian deadlift 3×8"], lastAt: .now.addingTimeInterval(-2 * 86400), sessions7d: 2)) }
    func getSnapshot(in context: Context, completion: @escaping (NextEntry) -> Void) { completion(NextEntry(date: .now, info: NextSessionWidgetInfo.load() ?? placeholder(in: context).info)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<NextEntry>) -> Void) {
        completion(Timeline(entries: [NextEntry(date: .now, info: NextSessionWidgetInfo.load())], policy: .after(.now.addingTimeInterval(3 * 3600))))
    }
}

struct NextSessionWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NextSession", provider: NextProvider()) { e in
            NextSessionView(info: e.info)
                .containerBackground(for: .widget) { Color.black }
                .widgetURL(URL(string: "pulse://strength"))
        }
        .configurationDisplayName("Next PT session")
        .description("Your next strength session and how many you've done this week.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

private struct NextSessionView: View {
    @Environment(\.widgetFamily) private var family
    let info: NextSessionWidgetInfo?
    var body: some View {
        if let info {
            switch family {
            case .accessoryRectangular:
                VStack(alignment: .leading) {
                    Text("Next: \(info.dayName)").font(.headline).lineLimit(1)
                    Text(info.exercises.prefix(2).joined(separator: ", ")).font(.caption).lineLimit(2)
                }
            default:
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Image(systemName: "dumbbell.fill").foregroundStyle(accent); Text("Next session").font(.caption).foregroundStyle(dim) }
                    Text(info.dayName).font(.headline).foregroundStyle(.white).lineLimit(1)
                    ForEach(info.exercises.prefix(family == .systemSmall ? 3 : 4), id: \.self) { Text($0).font(.caption2).foregroundStyle(.white).lineLimit(1) }
                    Spacer(minLength: 0)
                    Text(info.lastAt.map { "\(info.sessions7d) this week · last \($0.formatted(.relative(presentation: .named)))" } ?? "\(info.sessions7d) this week").font(.caption2).foregroundStyle(dim).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            Text("Open Pulse › More › Strength sessions to set up your plan.").font(.caption).foregroundStyle(.white)
        }
    }
}
