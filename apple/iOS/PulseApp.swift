import SwiftUI
import WidgetKit

@main
struct PulseApp: App {
    @Environment(\.scenePhase) private var phase
    init() { PhoneLink.shared.start(); StrengthLive.setUp(); SharedState.reloadWidgets = { WidgetCenter.shared.reloadAllTimelines() } }

    var body: some Scene {
        WindowGroup {
            RootView()
                .preferredColorScheme(.dark)
                .tint(Theme.energy)
        }
        .onChange(of: phase) { _, p in
            if p == .active { Task { await Features.shared.load(); await HealthModel.shared.refresh(); await FoodStore.shared.sync(); PhoneLink.shared.push(); await HealthUpload.runIfDue(); await StrengthSession.shared.load(); await StrengthSession.shared.flushPending() } }
        }
    }
}

struct RootView: View {
    @State private var model = HealthModel.shared
    @AppStorage("tab") private var tab = 0
    @State private var features = Features.shared

    var body: some View {
        if !model.authorised {
            Onboarding()
        } else {
            TabView(selection: $tab) {
                NavigationStack { TodayView() }.tabItem { Label("Today", systemImage: "circle.circle") }.tag(0)
                NavigationStack { BiologyView() }.tabItem { Label("Biology", systemImage: "heart.text.square") }.tag(1)
                if features.isOn("food") { NavigationStack { FoodView() }.tabItem { Label("Food", systemImage: "fork.knife") }.tag(2) }
                if features.isOn("scan") { NavigationStack { CheckView() }.tabItem { Label("Check", systemImage: "barcode.viewfinder") }.tag(3) }
                NavigationStack { MoreView() }.tabItem { Label("More", systemImage: "square.grid.2x2") }.tag(4)
            }
            .onOpenURL { url in if url.host == "strength" || url.host == "fasting" { tab = 4 } }
        }
    }
}

struct Onboarding: View {
    @State private var model = HealthModel.shared
    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            HStack(spacing: -18) {
                ScoreRing(value: 72, colour: Theme.strain, label: "").frame(width: 90, height: 90)
                ScoreRing(value: 86, colour: Theme.recovery, label: "").frame(width: 90, height: 90)
                ScoreRing(value: 64, colour: Theme.sleep, label: "").frame(width: 90, height: 90)
            }
            Text("Pulse").font(.system(size: 40, weight: .bold, design: .rounded))
            Text("Recovery, strain, sleep, stress and energy from your Apple Watch and Apple Health, plus a food log and a processed-food checker.")
                .multilineTextAlignment(.center).foregroundStyle(Theme.dim).padding(.horizontal, 30)
            Spacer()
            Button { Task { await model.authorise() } } label: {
                Text("Connect Apple Health").font(.headline).frame(maxWidth: .infinity).padding()
                    .background(Capsule().fill(Theme.energy)).foregroundStyle(.black)
            }
            .padding(.horizontal, 24)
            if !model.error.isEmpty { Text(model.error).font(.footnote).foregroundStyle(.red) }
            Spacer().frame(height: 30)
        }
        .background(Theme.bg.ignoresSafeArea())
    }
}
