# Pulse: native iPhone + Apple Watch app

A standalone SwiftUI app for **Health**, **Food** and **Processed check**. It reads Apple Health directly
(your Apple Watch, plus anything else that writes to Health such as Hume, Withings or Garmin via their apps),
so it works on its own without the web server. If you add the server address and app key it also syncs with
https://fitness.russellbridge.co.uk.

## What's in it

**iPhone**
- **Today**: Strain, Recovery and Sleep rings, a daily suggestion with a strain target, Energy bank (charged by
  recovery and sleep, drained by strain and stress through the day), hourly Stress, activity and today's workouts,
  nutrition and hydration, last 7 days, and the weekly AI review from the server.
- **Recovery / Sleep / Strain detail**: what went into each score, sleep stages chart, sleep need for tonight,
  heart rate today, time in zones, workouts, 30-day trends.
- **Biology**: resting HR, HRV, respiratory rate, blood oxygen, wrist temperature, VO2 max, weight, body fat,
  blood pressure and steps against your own usual range. Plus all Garmin / Withings / Apple sensors from
  Home Assistant (through the server).
- **Food**: calories and macros vs targets, meals, scan a barcode (Open Food Facts), photo of a meal (AI estimate
  via the server), type it in, one-tap quick add, processed score per item. Saved to Apple Health and synced with
  the web food log (works offline and syncs later).
- **Check**: live barcode scanner, 0-100 processed score (same rules as `src/scan/processing.ts`, ported to
  `Shared/Processing.swift`), NOVA group, additives with plain-English reasons, UK traffic lights, better UK swaps,
  label photo when there's no barcode, add to food log, history.
- **More**: Journal (water, caffeine, alcohol counters that sync with the web habit log; yes/no habits; how each
  habit moves your next-morning recovery), mood check-in, goals and weekly AI review, Home Assistant sensors, Settings.

**Apple Watch** (runs on its own, also over Wi-Fi/cellular)
- Strain / Recovery / Sleep rings, Energy bank and stress, quick-add food from your recents, water, and a
  processed check by barcode number with your phone's recent scans synced across.
- **Outdoor** (second page): record a Walk, Run or Ride. A real workout session, so it keeps going with the
  screen off: GPS route, heart rate, distance, pace or speed, steps and cadence (rides: cadence and power from
  paired sensors), calories, height. Swipe for controls / numbers / map / km stages; a tap on the wrist at each km.
  Saved to Apple Health with the route, and sent to the web app's History when the server is set up.

**Apple Watch: Strength** (third page): start the next session from your PT plan. Tick off sets with the
Digital Crown (tap reps or kg, turn the crown), Done or Missed, an optional RPE straight after each set, a
full-screen rest countdown with a tap on the wrist when it's over, heart rate saved with every set, Lock (water
lock) against stray crown presses, Next exercise, and "Machine taken" to swap in the planned backup. Saved to
Apple Health as a strength workout and to the PT log and History on the server (kept on the watch and sent
later if it's offline). Targets use the same rules as the web app (`Shared/Strength.swift`).

**iPhone: More › Strength sessions**: the same session on the phone, with a **Live Activity** on the Lock
Screen and Dynamic Island: exercise, set, target, rest countdown, and buttons to **Log set**, **Skip rest** or go
to the **Next** exercise without opening Pulse (`Strength/StrengthIntents.swift`). A "Rest over" notification
when the phone is in your pocket. **Voice PT**: tick "Voice PT in my headphones" for a coach that talks you through the session (brief, weights, rest countdowns, holds, wrap-up), dipping your music while it speaks (`iOS/VoiceCoach.swift`; needs the `audio` background mode in `project.yml`, so rerun xcodegen). **Widgets**: "Next PT session" for the Home Screen (small, medium) and Lock Screen.
The widget extension shares data through the app group `group.uk.co.russellbridge.pulse` (Xcode adds it when you
pick your team; if it complains, tick App Groups under Signing & Capabilities for both Pulse and PulseWidgets).

**iPhone: More › Outdoor** lists outdoor walks, runs and rides in Apple Health (Pulse or any app that saves a
route), with the route coloured by heart rate, pace or height, stages per km / 500 m / mile / 1,000 steps
(pace, heart rate, steps, cadence, climb), charts you can drag to move a marker on the map, and "Send to my web History".

Scores are our own formulas (see `Shared/Scores.swift`), not medical advice.

## Build and install (Mac)

You need a Mac with **Xcode 15 or later** and an Apple ID. A free Apple ID works for installing on your own
devices (apps expire after 7 days and need re-installing); a paid Apple Developer account (£79/year) removes that
limit and allows TestFlight.

1. `brew install xcodegen`
2. `cd apple && xcodegen` (creates `Pulse.xcodeproj`)
3. `open Pulse.xcodeproj`
4. For both the **Pulse** and **PulseWatch** targets: Signing & Capabilities > Team = your Apple ID.
   If Xcode says the bundle id is taken, change `uk.co.russellbridge` in `project.yml` and run `xcodegen` again.
5. Plug in the iPhone (enable Developer Mode on it: Settings > Privacy & Security > Developer Mode), pick it as the
   run destination and press Run. The watch app installs with it (or from the Watch app on the phone > Available Apps).
6. First launch: tap **Connect Apple Health** and allow everything. On the watch, open Pulse and allow Health too.
7. Optional: More > Settings > server `https://fitness.russellbridge.co.uk` and your app key.

## Files

- `project.yml`: XcodeGen spec (iOS 17+, watchOS 10+, HealthKit entitlements, camera / Health usage text)
- `Shared/`: scores, HealthKit, processed rules, Open Food Facts, server API, stores, phone-watch link
- `iOS/`: iPhone screens. `Watch/`: watch screens.
- `Strength/`: Live Activity attributes and its Lock Screen buttons (in the app and the widget extension).
- `Widgets/`: the widget extension (Live Activity UI, Next PT session widget).
