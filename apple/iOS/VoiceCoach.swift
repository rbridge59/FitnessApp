import AVFoundation
import SwiftUI

/// Voice PT on the iPhone: the same script as the web app (src/coach/voicePt.ts), spoken through your
/// headphones during a Strength session. Music is lowered while the coach talks and comes back after.
/// With "Keep talking when locked" a silent sound keeps Pulse awake so rest cues still play in your pocket.
@MainActor
final class VoiceCoach: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = VoiceCoach()

    enum Style: String, CaseIterable { case calm, upbeat, tough
        var label: String { self == .calm ? "Calm" : self == .upbeat ? "Upbeat" : "Tough love" } }

    // Settings (shared with VoiceCoachOptions through UserDefaults).
    private let d = UserDefaults.standard
    var on: Bool { d.bool(forKey: "voicePT.on") }
    var styleRaw: String { d.string(forKey: "voicePT.style") ?? Style.upbeat.rawValue }
    var full: Bool { d.object(forKey: "voicePT.full") as? Bool ?? true }
    var keepAwake: Bool { d.object(forKey: "voicePT.locked") as? Bool ?? true }
    var useAI: Bool { d.object(forKey: "voicePT.ai") as? Bool ?? true }
    var rate: Double { d.object(forKey: "voicePT.rate") as? Double ?? 0.5 }
    var style: Style { Style(rawValue: styleRaw) ?? .upbeat }

    private let synth = AVSpeechSynthesizer()
    private var silent: AVAudioPlayer?
    private var ticker: Timer?
    private var ai: VoiceLines?
    private var lastLine = ""

    // What we last saw of the session, to work out what just happened.
    private var wasRunning = false
    private var lastStates: [[StrengthSession.SetState]] = []
    private var lastRestUntil: Date?
    private var lastRestSecond = -1
    private var halfSaid = false
    private var seed = 0
    private(set) var holdLeft: Int?
    var onHoldTick: (() -> Void)?

    override init() { super.init(); synth.delegate = self }

    // MARK: Speaking

    private func configure(duck: Bool) {
        let a = AVAudioSession.sharedInstance()
        try? a.setCategory(.playback, mode: .voicePrompt, options: duck ? [.duckOthers, .interruptSpokenAudioAndMixWithOthers] : [.mixWithOthers])
        try? a.setActive(true)
    }

    func say(_ text: String, cut: Bool = false) {
        guard on, !text.isEmpty else { return }
        if cut { synth.stopSpeaking(at: .immediate) }
        if !synth.isSpeaking {
            silent?.stop()
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            configure(duck: true)
        }
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "en-GB")
        u.rate = Float(rate)
        u.postUtteranceDelay = 0.1
        lastLine = text
        synth.speak(u)
    }
    func repeatLast() { say(lastLine, cut: true) }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { Task { @MainActor in self.idle() } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { Task { @MainActor in self.idle() } }
    /// Nothing left to say: let the music come back up, and keep a silent sound going if asked.
    private func idle() {
        guard !synth.isSpeaking else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        if StrengthSession.shared.running && on && keepAwake { configure(duck: false); startSilent() }
    }
    private func startSilent() {
        if silent == nil {
            // One second of silence (16-bit mono WAV), looped.
            let rateHz = 8000, n = rateHz
            var d = Data("RIFF".utf8); d.append(le(UInt32(36 + n * 2))); d.append(Data("WAVEfmt ".utf8))
            d.append(le(UInt32(16))); d.append(le(UInt16(1))); d.append(le(UInt16(1))); d.append(le(UInt32(rateHz))); d.append(le(UInt32(rateHz * 2))); d.append(le(UInt16(2))); d.append(le(UInt16(16)))
            d.append(Data("data".utf8)); d.append(le(UInt32(n * 2))); d.append(Data(count: n * 2))
            silent = try? AVAudioPlayer(data: d); silent?.numberOfLoops = -1; silent?.volume = 0
        }
        silent?.play()
    }
    private func le<T: FixedWidthInteger>(_ v: T) -> Data { withUnsafeBytes(of: v.littleEndian) { Data($0) } }

    // MARK: Following the session

    /// Called whenever the Strength session changes (from StrengthLive.update).
    func sessionChanged(_ s: StrengthSession) {
        defer { wasRunning = s.running; lastStates = s.items.map { $0.sets.map(\.state) }; if !s.resting { lastRestUntil = nil } else { lastRestUntil = s.restUntil } }
        guard on else { return }
        if s.running && !wasRunning { begin(s); return }
        if !s.running { if wasRunning { stop() }; return }
        if ticker == nil { startTicker() }
        // A set just ticked off?
        for (xi, it) in s.items.enumerated() {
            let before = lastStates[safe: xi] ?? []
            for (si, row) in it.sets.enumerated() where row.state != .todo && (before[safe: si] ?? .todo) == .todo {
                afterSet(s, xi: xi, si: si, missed: row.state == .missed); return
            }
        }
        // Rest skipped early: straight into the next set.
        if lastRestUntil != nil && !s.resting && (lastRestUntil ?? .distantPast) > .now.addingTimeInterval(1) { nextSet(s) }
    }

    private func begin(_ s: StrengthSession) {
        halfSaid = false; seed = 0; ai = nil; lastStates = s.items.map { $0.sets.map(\.state) }
        startTicker()
        if useAI { Task { await fetchAI(s); speakBrief(s) } } else { speakBrief(s) }
    }
    private func speakBrief(_ s: StrengthSession) {
        let sets = s.items.reduce(0) { $0 + $1.sets.count }
        let opener = ["calm": ["Let's get started.", "Nice and steady today."], "upbeat": ["Right, let's do this!", "Let's get to work!"], "tough": ["No excuses today. Here we go.", "Time to earn it."]][style.rawValue]![sets % 2]
        let mins = max(5, Int((Double(s.items.reduce(0) { $0 + $1.sets.count * ((hold($1.ex.reps) ?? 40) + $1.ex.restSec) + 60 }) / 300).rounded()) * 5)
        say(ai?.intro ?? "\(opener) \(s.dayName): \(s.items.count) exercises, \(sets) sets, about \(mins) minutes.", cut: true)
        if let first = s.items.first { say(exerciseLine(first, first: true)); say(setLine(first, set: 1)) }
    }
    private func stop() { ticker?.invalidate(); ticker = nil; silent?.stop(); try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }

    private func afterSet(_ s: StrengthSession, xi: Int, si: Int, missed: Bool) {
        seed += 1
        let finished = !s.items.flatMap(\.sets).contains { $0.state == .todo }
        let praise = ["calm": ["Well done.", "Nicely controlled.", "Good set."], "upbeat": ["Great set!", "Brilliant, that was strong!", "Lovely work!"], "tough": ["Good. Next one has to be better.", "That's the standard."]][style.rawValue]!
        let miss = ["calm": "That's fine, it happens.", "upbeat": "No worries, that's how we get stronger!", "tough": "Missed it. Reset and take it back."][style.rawValue]!
        var line = missed ? miss : praise[seed % praise.count]
        if missed, let nextKg = s.items[safe: xi]?.sets[safe: si + 1]?.kg, nextKg > 0 { line += " I've dropped the next set to \(kg(nextKg))." }
        if finished {
            let done = s.items.flatMap(\.sets).filter { $0.state == .done }.count
            let mins = max(1, Int(Date.now.timeIntervalSince(s.started) / 60))
            say("\(line) That's the session done. \(done) sets in \(mins) \(mins == 1 ? "minute" : "minutes")\(s.volumeKg > 0 ? ", \(Int(s.volumeKg)) kilos lifted" : ""). \(ai?.outro ?? "Brilliant work. Tap Finish and save when you're ready.")", cut: true)
            return
        }
        if s.resting, let until = s.restUntil { line += " \(missed ? "Take" : "Rest") \(secs(Int(until.timeIntervalSinceNow.rounded())))\(missed ? " to recover" : "")." }
        say(line, cut: true)
        if !halfSaid && s.totalCount >= 6 && s.doneCount * 2 >= s.totalCount { halfSaid = true; say(style == .tough ? "Halfway. The work starts now." : style == .calm ? "You're halfway through. Good steady work." : "Halfway there, you're flying!") }
        // Moved on to a new exercise: introduce it during the rest.
        if s.current != xi, let it = s.item { say(exerciseLine(it, first: false)) }
        if !s.resting { nextSet(s) }
        lastRestSecond = -1
    }
    private func nextSet(_ s: StrengthSession) { if let it = s.item, let si = s.setIndex { say(setLine(it, set: si + 1), cut: true) } }

    private func startTicker() {
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in Task { @MainActor in self.tick() } }
    }
    private func tick() {
        let s = StrengthSession.shared
        guard on, s.running else { return }
        if let until = s.restUntil {
            let left = Int(until.timeIntervalSinceNow.rounded(.up))
            if left <= 0 {
                if lastRestUntil != nil { lastRestUntil = nil; nextSet(s) }
            } else if left != lastRestSecond {
                lastRestSecond = left; lastRestUntil = until
                let total = Int(s.restTotal)
                if total >= 75 && left == total / 2 && left > 20 { say("\(secs(left)) left.") }
                else if left == 10 && total > 15 { say(s.item.map { s.setIndex == 0 ? "10 seconds. Get ready for \($0.name)." : "10 seconds. Get ready." } ?? "10 seconds.") }
                else if left <= 3 { say("\(left)", cut: true) }
            }
        }
    }

    // MARK: Holds

    /// Count a hold down out loud and tick the set off at the end.
    func startHold() {
        let s = StrengthSession.shared
        guard let it = s.item, let total = hold(it.ex.reps) else { return }
        holdTimer?.invalidate()
        holdTotal = total; holdLeft = total; onHoldTick?()
        say("Hold. Go.", cut: true)
        holdTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in Task { @MainActor in self.holdStep() } }
    }
    func stopHold() { holdTimer?.invalidate(); holdTimer = nil; holdLeft = nil; onHoldTick?() }
    private var holdTimer: Timer?
    private var holdTotal = 0
    private func holdStep() {
        guard let l = holdLeft else { stopHold(); return }
        let left = l - 1, total = holdTotal
        holdLeft = left; onHoldTick?()
        if left <= 0 { stopHold(); say("And rest. Well held.", cut: true); StrengthSession.shared.complete() }
        else if left <= 3 { say("\(left)", cut: true) }
        else if left == 10 && total > 15 { say("10 seconds left.") }
        else if total >= 40 && left == total / 2 { say("Halfway. Keep breathing.") }
    }

    // MARK: Lines

    func hold(_ reps: String) -> Int? {
        let r = reps.trimmingCharacters(in: .whitespaces).lowercased()
        guard let n = Int(r.prefix { $0.isNumber }), r.hasSuffix("s") || r.hasSuffix("m") else { return nil }
        return r.hasSuffix("m") && !r.hasSuffix("s") ? n * 60 : n
    }
    func kg(_ v: Double) -> String {
        let w = Int(v), f = v - Double(w)
        return "\(w)\(f == 0.5 ? " and a half" : f == 0.25 ? " and a quarter" : f == 0.75 ? " and three quarters" : f > 0 ? String(format: ".%02d", Int((f * 100).rounded())) : "") kilos"
    }
    func secs(_ s: Int) -> String {
        if s < 60 { return "\(s) seconds" }
        let m = s / 60, r = s % 60
        if r == 0 { return m == 1 ? "1 minute" : "\(m) minutes" }
        if r == 30 { return m == 1 ? "a minute and a half" : "\(m) and a half minutes" }
        return "\(m == 1 ? "1 minute" : "\(m) minutes") \(r)"
    }
    private func target(_ it: StrengthSession.Item, set i: Int) -> String {
        if let h = hold(it.ex.reps) { return "a \(h) second hold" }
        let row = it.sets[safe: i] ?? it.sets[0]
        let reps = row.reps > 0 ? "\(Int(row.reps)) reps" : "\(it.ex.reps) reps"
        return row.kg > 0 ? "\(reps) at \(kg(row.kg))" : reps
    }
    private func exerciseLine(_ it: StrengthSession.Item, first: Bool) -> String {
        var t = "\(first ? "First up" : "Next up"): \(it.name). \(it.sets.count) \(it.sets.count == 1 ? "set" : "sets") of \(target(it, set: 0))."
        if full, let cue = ai?.cues[it.name]?.first { t += " \(cue)" }
        if full, let note = it.ex.note, !note.isEmpty { t += " \(note)." }
        return t
    }
    private func setLine(_ it: StrengthSession.Item, set n: Int) -> String {
        let last = n == it.sets.count && it.sets.count > 1
        let lastText = ["calm": "Last set of this one.", "upbeat": "Last set, make it count!", "tough": "Last set. Leave nothing behind."][style.rawValue]!
        let go = hold(it.ex.reps) != nil ? "Get into position and tap Start hold." : ["calm": "Start when you are ready.", "upbeat": "Off you go!", "tough": "Go."][style.rawValue]!
        var cue = ""
        if full, n == 2, let c = ai?.cues[it.name]?[safe: 1] { cue = " \(c)" }
        let tw = target(it, set: n - 1)
        return "Set \(n) of \(it.sets.count).\(last ? " \(lastText)" : "") \(tw.prefix(1).uppercased())\(tw.dropFirst()).\(cue) \(go)"
    }

    // MARK: AI lines (optional, from the server)

    struct VoiceLines: Decodable { var intro: String; var outro: String; var cues: [String: [String]] = [:]
        enum K: String, CodingKey { case intro, outro, exercises }
        struct Ex: Decodable { var name: String; var cues: [String] }
        init(from d: Decoder) throws { let c = try d.container(keyedBy: K.self); intro = try c.decode(String.self, forKey: .intro); outro = try c.decode(String.self, forKey: .outro)
            cues = Dictionary((try c.decode([Ex].self, forKey: .exercises)).map { ($0.name, $0.cues) }, uniquingKeysWith: { a, _ in a }) } }
    private struct Ask: Encodable { var style: String; var planName: String; var dayName: String; var exercises: [AskEx] }
    private struct AskEx: Encodable { var name: String; var sets: Int; var reps: String; var kg: Double?; var targetReps: Double?; var why: String }
    private func fetchAI(_ s: StrengthSession) async {
        let ask = Ask(style: style.rawValue, planName: s.plan?.name ?? "", dayName: s.dayName,
                      exercises: s.items.map { AskEx(name: $0.name, sets: $0.sets.count, reps: $0.ex.reps, kg: ($0.sets.first?.kg ?? 0) > 0 ? $0.sets.first?.kg : nil, targetReps: ($0.sets.first?.reps ?? 0) > 0 ? $0.sets.first?.reps : nil, why: $0.why) })
        ai = try? await ServerAPI.request("/api/pt/voice", method: "POST", body: ask, timeout: 8)
    }
}

/// The Voice PT switch and options, shown before and during a Strength session.
struct VoiceCoachOptions: View {
    @AppStorage("voicePT.on") private var on = false
    @AppStorage("voicePT.style") private var style = VoiceCoach.Style.upbeat.rawValue
    @AppStorage("voicePT.full") private var full = true
    @AppStorage("voicePT.locked") private var locked = true
    @AppStorage("voicePT.ai") private var ai = true
    var body: some View {
        Toggle(isOn: $on) { Label("Voice PT in my headphones", systemImage: "headphones") }
        if on {
            Picker("Coach", selection: $style) { ForEach(VoiceCoach.Style.allCases, id: \.rawValue) { Text($0.label).tag($0.rawValue) } }
            Toggle("Form cues and tips", isOn: $full)
            Toggle("Keep talking when the phone is locked", isOn: $locked)
            Toggle("Personal lines from the AI coach", isOn: $ai)
            Button("Test voice") { VoiceCoach.shared.say(style == "tough" ? "Testing. Can you hear me? Good. Now lift." : "Testing! You should hear me nice and clear over your music.", cut: true) }
        }
    }
}
