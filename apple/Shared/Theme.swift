import SwiftUI

/// Visual language: near-black canvas, soft rounded cards, one colour per score
/// (recovery green, strain orange, sleep violet, stress amber, energy teal).
enum Theme {
    static let bg = Color(red: 0.04, green: 0.04, blue: 0.05)
    static let card = Color(red: 0.11, green: 0.11, blue: 0.13)
    static let cardHi = Color(red: 0.16, green: 0.16, blue: 0.19)
    static let line = Color.white.opacity(0.08)
    static let dim = Color.white.opacity(0.55)

    static let recovery = Color(red: 0.24, green: 0.86, blue: 0.52)
    static let strain = Color(red: 1.0, green: 0.55, blue: 0.22)
    static let sleep = Color(red: 0.56, green: 0.49, blue: 1.0)
    static let stress = Color(red: 1.0, green: 0.76, blue: 0.20)
    static let energy = Color(red: 0.20, green: 0.80, blue: 0.86)
    static let nutrition = Color(red: 1.0, green: 0.38, blue: 0.48)
    static let protein = Color(red: 0.36, green: 0.62, blue: 1.0)
    static let carbs = Color(red: 1.0, green: 0.76, blue: 0.20)
    static let fat = Color(red: 1.0, green: 0.42, blue: 0.62)

    static func band(_ score: Double) -> Color {
        score >= 67 ? recovery : score >= 34 ? stress : Color(red: 1, green: 0.33, blue: 0.33)
    }
}

/// Circular gauge used for every score.
struct ScoreRing: View {
    var value: Double          // 0...100
    var colour: Color
    var lineWidth: CGFloat = 10
    var label: String? = nil
    var caption: String? = nil

    var body: some View {
        ZStack {
            Circle().stroke(colour.opacity(0.16), lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: max(0.001, min(1, value / 100)))
                .stroke(AngularGradient(colors: [colour.opacity(0.65), colour], center: .center), style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.8), value: value)
            VStack(spacing: 0) {
                Text(label ?? "\(Int(value.rounded()))").font(.system(.title2, design: .rounded).weight(.bold)).monospacedDigit()
                if let caption { Text(caption).font(.caption2).foregroundStyle(Theme.dim) }
            }
            .minimumScaleFactor(0.5)
            .padding(lineWidth)
        }
    }
}

struct Card<Content: View>: View {
    var title: String? = nil
    var trailing: String? = nil
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if title != nil || trailing != nil {
                HStack {
                    if let title { Text(title).font(.headline) }
                    Spacer()
                    if let trailing { Text(trailing).font(.caption).foregroundStyle(Theme.dim) }
                }
            }
            content
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Theme.card))
    }
}

/// A slim horizontal bar, e.g. for macros or score parts.
struct Bar: View {
    var fraction: Double
    var colour: Color
    var height: CGFloat = 8
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(colour.opacity(0.16))
                Capsule().fill(colour).frame(width: max(height, g.size.width * min(1, max(0, fraction))))
            }
        }
        .frame(height: height)
    }
}

extension Double {
    var r0: String { String(Int(self.rounded())) }
    var r1: String { String(format: "%.1f", self) }
}

func hoursMinutes(_ hours: Double) -> String {
    let m = Int((hours * 60).rounded())
    return "\(m / 60)h \(String(format: "%02d", m % 60))m"
}
