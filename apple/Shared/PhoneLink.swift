import Foundation
import WatchConnectivity

/// Keeps the watch in step with the phone: server address, app key, targets and recent scans
/// go phone -> watch. The watch still works on its own (it reads Apple Health itself and can
/// reach the internet over Wi-Fi or cellular).
final class PhoneLink: NSObject, WCSessionDelegate {
    static let shared = PhoneLink()

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Phone side: push settings and recent scans to the watch.
    @MainActor func push() {
        #if os(iOS)
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
        let scans = (try? JSONEncoder().encode(Array(ScanHistory.shared.items.prefix(20)))) ?? Data()
        let recents = (try? JSONEncoder().encode(FoodStore.shared.recents)) ?? Data()
        try? s.updateApplicationContext([
            "server": Settings.server, "appKey": Settings.appKey, "kcalTarget": Settings.calorieTarget,
            "proteinTarget": Settings.proteinTarget, "birthYear": Settings.birthYear ?? 0, "scans": scans, "recents": recents,
            "features": Features.shared.on, "fastStart": SharedState.fast()?.start.timeIntervalSince1970 ?? 0, "fastTarget": SharedState.fast()?.targetH ?? 0,
        ])
        #endif
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        #if os(iOS)
        if state == .activated { Task { @MainActor in self.push() } }
        #endif
    }

    func session(_ session: WCSession, didReceiveApplicationContext ctx: [String: Any]) {
        #if os(watchOS)
        Task { @MainActor in
            if let v = ctx["server"] as? String { Settings.server = v }
            if let v = ctx["appKey"] as? String { Settings.appKey = v }
            if let v = ctx["kcalTarget"] as? Double { Settings.calorieTarget = v }
            if let v = ctx["proteinTarget"] as? Double { Settings.proteinTarget = v }
            if let v = ctx["birthYear"] as? Int, v > 0 { Settings.birthYear = v }
            if let d = ctx["scans"] as? Data, let list = try? JSONDecoder().decode([ScanHistory.Item].self, from: d) {
                let mine = ScanHistory.shared.items.filter { i in !list.contains { $0.id == i.id } }
                ScanHistory.shared.replace((list + mine).sorted { $0.at > $1.at })
            }
            if let f = ctx["features"] as? [String: Bool] { Features.shared.replace(f) }
            if let s = ctx["fastStart"] as? Double {
                SharedState.saveFast(s > 0 ? FastCurrent(start: ISO8601.string(Date(timeIntervalSince1970: s)), targetH: ctx["fastTarget"] as? Double ?? 16, hours: 0, pct: 0, endsAt: "", stage: fastStages[0]) : nil)
            }
            if let d = ctx["recents"] as? Data, let list = try? JSONDecoder().decode([FoodEntry].self, from: d) {
                FoodStore.shared.mergeRecents(list)
            }
        }
        #endif
    }

    #if os(iOS)
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { WCSession.default.activate() }
    #endif
}

extension FoodStore {
    /// Watch: remember the phone's recent foods for one-tap logging (without double-counting them).
    func mergeRecents(_ list: [FoodEntry]) {
        let known = Set(entries.map(\.time))
        let extra = list.filter { !known.contains($0.time) && !Calendar.current.isDateInToday($0.date) }
        if !extra.isEmpty { entries.append(contentsOf: extra); Disk.save("food", entries) }
    }
}
