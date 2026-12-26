//! ride-bridge: gives the game Bluetooth. The game listens on a local port and starts this program with
//! that port number; each side then sends one JSON object per line. It exits when the game does.
//! `ride-bridge <port> --fake` plays pretend devices instead, for testing without a bike.
mod protocol;

use btleplug::api::{Central, CharPropFlags, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use protocol::*;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::{sleep, timeout};
use uuid::{uuid, Uuid};

const fn short(id: u16) -> Uuid { Uuid::from_u128(((id as u128) << 96) | 0x0000_0000_0000_1000_8000_00805f9b34fb) }
const FTMS: Uuid = short(0x1826);
const BIKE_DATA: Uuid = short(0x2ad2);
const TREADMILL_DATA: Uuid = short(0x2acd);
const ROWER_DATA: Uuid = short(0x2ad1);
const INCLINE_RANGE: Uuid = short(0x2ad5);
const CONTROL: Uuid = short(0x2ad9);
const PM5: Uuid = uuid!("ce060000-43e5-11e4-916c-0800200c9a66");
const PM5_STATUS: Uuid = uuid!("ce060032-43e5-11e4-916c-0800200c9a66");
const HEART: Uuid = short(0x180d);
const HEART_DATA: Uuid = short(0x2a37);
const ZWIFT_V2: Uuid = short(0xfc82);
const ZWIFT: Uuid = uuid!("00000001-19ca-4651-86e5-fa29dcdd09d1");
const ZWIFT_EVENTS: Uuid = uuid!("00000002-19ca-4651-86e5-fa29dcdd09d1");
const ZWIFT_WRITE: Uuid = uuid!("00000003-19ca-4651-86e5-fa29dcdd09d1");
const ZWIFT_REPLY: Uuid = uuid!("00000004-19ca-4651-86e5-fa29dcdd09d1");
const ZWIFT_COMPANY: u16 = 2378;

type Out = mpsc::UnboundedSender<Value>;
type Res<T> = Result<T, String>;
fn why<E: std::fmt::Display>(what: &str) -> impl FnOnce(E) -> String + '_ { move |e| format!("{what}: {e}") }

/// Lets the fitness app's "Play in Pulse Ride" button open the game: pulseride:// links, for this Windows user only.
fn register(exe: &str) {
    const KEY: &str = r"HKCU\Software\Classes\pulseride";
    let set = |key: &str, name: &[&str], value: &str| {
        std::process::Command::new("reg").arg("add").arg(key).args(name).args(["/d", value, "/f"]).output().is_ok_and(|o| o.status.success())
    };
    let ok = set(KEY, &["/ve"], "URL:Pulse Ride") && set(KEY, &["/v", "URL Protocol"], "")
        && set(&format!(r"{KEY}\shell\open\command"), &["/ve"], &format!("\"{exe}\" -- \"%1\""));
    std::process::exit(if ok { 0 } else { 1 });
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let (Some("--register"), Some(exe)) = (args.get(1).map(String::as_str), args.get(2)) { return register(exe); }
    let Some(port) = args.get(1).and_then(|p| p.parse::<u16>().ok()) else {
        eprintln!("ride-bridge is started by the game. Usage: ride-bridge <port> [--fake]");
        std::process::exit(2);
    };
    let Ok(sock) = tokio::net::TcpStream::connect(("127.0.0.1", port)).await else {
        eprintln!("No game is listening on port {port}");
        std::process::exit(1);
    };
    let (rx, mut tx) = sock.into_split();
    let (out, mut outbox) = mpsc::unbounded_channel::<Value>();
    tokio::spawn(async move {
        while let Some(v) = outbox.recv().await {
            if tx.write_all(format!("{v}\n").as_bytes()).await.is_err() { break; }
        }
    });
    let (resist, resist_rx) = watch::channel(encode_sim(0.0, 0.004, 0.51));
    let (incline, incline_rx) = watch::channel(None);
    let fake = args.iter().any(|a| a == "--fake");
    let mut hub = Hub { out, adapter: None, fake, scan: None, seen: Default::default(), links: HashMap::new(), resist: resist_rx, incline: incline_rx };
    hub.out.send(json!({"ev": "ready", "fake": fake})).ok();

    let mut lines = BufReader::new(rx).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(c) = serde_json::from_str::<Value>(&line) else { continue };
        let num = |k: &str, d: f64| c[k].as_f64().filter(|v| v.is_finite()).unwrap_or(d);
        let id = c["id"].as_str().unwrap_or_default();
        match c["cmd"].as_str().unwrap_or_default() {
            "scan" => if let Err(msg) = hub.start_scan().await { hub.out.send(json!({"ev": "error", "about": "bluetooth", "msg": "Can't use Bluetooth. Check that it's turned on in Windows.", "detail": msg})).ok(); },
            "stop_scan" => hub.stop_scan().await,
            "connect" => hub.connect(id.into(), c["kind"].as_str().unwrap_or_default().into(), c["name"].as_str().unwrap_or_default().into()),
            "disconnect" => hub.disconnect(id).await,
            "sim" => { resist.send(encode_sim(num("grade", 0.0), num("crr", 0.004), num("cw", 0.51))).ok(); }
            "incline" => { incline.send(Some(num("pct", 0.0))).ok(); }
            "erg" => { resist.send(encode_erg(num("watts", 100.0))).ok(); }
            _ => {}
        }
    }
    // The game has gone: level the trainer (and CLIMB) and any treadmill we tilted, then let go of everything.
    resist.send(encode_sim(0.0, 0.004, 0.51)).ok();
    if incline.borrow().is_some() { incline.send(Some(0.0)).ok(); }
    if hub.links.values().any(|l| l.kind == "trainer" || l.kind == "treadmill") { sleep(Duration::from_millis(900)).await; }
    let ids: Vec<String> = hub.links.keys().cloned().collect();
    for id in ids { timeout(Duration::from_secs(2), hub.disconnect(&id)).await.ok(); }
}

struct Link { kind: String, task: JoinHandle<()>, device: Option<Peripheral> }
struct Hub {
    out: Out, adapter: Option<Adapter>, fake: bool, scan: Option<JoinHandle<()>>,
    seen: std::sync::Arc<std::sync::Mutex<HashMap<String, Peripheral>>>, links: HashMap<String, Link>, resist: watch::Receiver<Vec<u8>>, incline: watch::Receiver<Option<f64>>,
}

impl Hub {
    async fn start_scan(&mut self) -> Res<()> {
        if self.fake {
            for (id, name, kind) in [("f1", "KICKR 0000 (pretend)", "trainer"), ("f2", "Heart strap (pretend)", "hr"), ("f3", "Zwift Click (pretend)", "controller"),
                ("f4", "Treadmill (pretend)", "treadmill"), ("f5", "Rower (pretend)", "rower")] {
                self.out.send(json!({"ev": "found", "id": id, "name": name, "kind": kind, "rssi": -50})).ok();
            }
            return Ok(());
        }
        if self.scan.as_ref().is_some_and(|s| !s.is_finished()) { return Ok(()); }
        if self.adapter.is_none() {
            let m = Manager::new().await.map_err(why("Bluetooth isn't available"))?;
            self.adapter = m.adapters().await.map_err(why("Bluetooth isn't available"))?.into_iter().next();
        }
        let a = self.adapter.clone().ok_or("No Bluetooth adapter found. Turn Bluetooth on, or plug in a USB Bluetooth adapter.")?;
        // No service filter: Zwift controllers and some straps only show their name.
        a.start_scan(ScanFilter::default()).await.map_err(why("Couldn't search for devices. Is Bluetooth turned on?"))?;
        let (out, seen) = (self.out.clone(), self.seen.clone());
        self.scan = Some(tokio::spawn(async move {
            let mut told = HashSet::new();
            loop {
                for p in a.peripherals().await.unwrap_or_default() {
                    let Ok(Some(props)) = p.properties().await else { continue };
                    let name = props.local_name.unwrap_or_default();
                    let kind = if props.services.contains(&FTMS) || props.service_data.contains_key(&FTMS) || name.starts_with("FS-") {
                        // "FS-" is FitShow, which many treadmills use and don't always say so in the advert.
                        props.service_data.get(&FTMS).and_then(|d| ftms_kind(d)).unwrap_or(if name.starts_with("FS-") { "treadmill" } else { "trainer" })
                    }
                        else if props.services.contains(&PM5) || name.starts_with("PM5") { "rower" }
                        else if props.services.contains(&ZWIFT) || props.services.contains(&ZWIFT_V2) || props.manufacturer_data.contains_key(&ZWIFT_COMPANY) || name.starts_with("Zwift") { "controller" }
                        else if props.services.contains(&HEART) { "hr" }
                        else { continue };
                    // Wait for the name, which often arrives in a later packet.
                    if name.is_empty() { continue; }
                    let id = p.id().to_string();
                    seen.lock().unwrap().insert(id.clone(), p);
                    if told.insert(id.clone()) { out.send(json!({"ev": "found", "id": id, "name": name, "kind": kind, "rssi": props.rssi})).ok(); }
                }
                sleep(Duration::from_millis(700)).await;
            }
        }));
        Ok(())
    }

    async fn stop_scan(&mut self) {
        if let Some(s) = self.scan.take() { s.abort(); }
        if let Some(a) = &self.adapter { a.stop_scan().await.ok(); }
    }

    fn connect(&mut self, id: String, kind: String, name: String) {
        if self.links.get(&id).is_some_and(|l| !l.task.is_finished()) { return; }
        let (out, resist, incline) = (self.out.clone(), self.resist.clone(), self.incline.clone());
        if self.fake {
            let task = tokio::spawn(fake_device(id.clone(), kind.clone(), name, out, resist, incline));
            self.links.insert(id, Link { kind, task, device: None });
            return;
        }
        let Some(p) = self.seen.lock().unwrap().get(&id).cloned() else {
            out.send(json!({"ev": "error", "about": id, "msg": "That device isn't in range any more. Search again."})).ok();
            return;
        };
        let (dev, i, k) = (p.clone(), id.clone(), kind.clone());
        let task = tokio::spawn(async move {
            let mut had = false; // reconnect only if it worked once
            for wait in [2, 3, 5, 5, 10, 10, 20, 30].into_iter().cycle() {
                let r = session(&p, &i, &k, &name, &out, resist.clone(), incline.clone(), &mut had).await;
                p.disconnect().await.ok();
                let msg = r.err().unwrap_or_else(|| "Connection lost".into());
                out.send(json!({"ev": "lost", "id": i, "kind": k, "msg": msg, "retrying": had})).ok();
                if !had { return; }
                sleep(Duration::from_secs(wait)).await;
            }
        });
        self.links.insert(id, Link { kind, task, device: Some(dev) });
    }

    async fn disconnect(&mut self, id: &str) {
        let Some(l) = self.links.remove(id) else { return };
        l.task.abort();
        if let Some(d) = l.device { d.disconnect().await.ok(); }
        self.out.send(json!({"ev": "lost", "id": id, "kind": l.kind, "msg": "Disconnected", "retrying": false})).ok();
    }
}

/// One connection to one device, from connecting until it drops.
async fn session(p: &Peripheral, id: &str, kind: &str, name: &str, out: &Out, mut resist: watch::Receiver<Vec<u8>>, mut incline: watch::Receiver<Option<f64>>, had: &mut bool) -> Res<()> {
    timeout(Duration::from_secs(20), p.connect()).await.map_err(|_| "It didn't answer. Close Zwift, the Wahoo app or any other app using it.")?.map_err(why("Couldn't connect"))?;
    timeout(Duration::from_secs(15), p.discover_services()).await.map_err(|_| "It connected but didn't list its features")?.map_err(why("Couldn't read its features"))?;
    let chars = p.characteristics();
    let find = |u: Uuid| chars.iter().find(|c| c.uuid == u).cloned();
    let need = |u: Uuid, what: &str| find(u).ok_or(format!("It doesn't offer {what}"));
    let mut notes = p.notifications().await.map_err(why("Couldn't listen to it"))?;
    let mut control: Option<Characteristic> = None;
    let mut shifter = Shifter::default();
    // Go by what the machine really offers. A treadmill must never be taken for a bike: the bike's "start" command
    // (op 0x07) would set the belt moving.
    let kind = match kind {
        "trainer" | "treadmill" | "rower" => if find(TREADMILL_DATA).is_some() { "treadmill" } else if find(BIKE_DATA).is_some() { "trainer" }
            else if find(ROWER_DATA).is_some() || find(PM5_STATUS).is_some() { "rower" } else { kind },
        k => k,
    };
    let mut range = (0.0, 12.0);
    let mut asked = false; // whether we've asked to control the treadmill
    match kind {
        "treadmill" => {
            p.subscribe(&need(TREADMILL_DATA, "speed data")?).await.map_err(why("Couldn't listen for speed"))?;
            if let Some(cp) = find(CONTROL) { if p.subscribe(&cp).await.is_ok() { control = Some(cp); } }
            if let Some(c) = find(INCLINE_RANGE) {
                if let Ok(b) = p.read(&c).await { if b.len() >= 4 { range = (i16::from_le_bytes([b[0], b[1]]) as f64 / 10.0, i16::from_le_bytes([b[2], b[3]]) as f64 / 10.0); } }
            }
        }
        "rower" => {
            let c = find(ROWER_DATA).or(find(PM5_STATUS)).ok_or("It doesn't offer rowing data")?;
            p.subscribe(&c).await.map_err(why("Couldn't listen for strokes"))?;
        }
        "trainer" => {
            p.subscribe(&need(BIKE_DATA, "power and speed data")?).await.map_err(why("Couldn't listen for power"))?;
            if let Some(cp) = find(CONTROL) {
                p.subscribe(&cp).await.map_err(why("Couldn't open resistance control"))?; // must come before any write
                for op in [0x00, 0x07] { p.write(&cp, &[op], WriteType::WithResponse).await.map_err(why("The trainer refused control"))?; }
                control = Some(cp);
            }
        }
        "hr" => p.subscribe(&need(HEART_DATA, "heart rate")?).await.map_err(why("Couldn't listen for heart rate"))?,
        _ => {
            p.subscribe(&need(ZWIFT_EVENTS, "button presses")?).await.map_err(why("Couldn't listen for buttons"))?;
            if let Some(c) = find(ZWIFT_REPLY) { p.subscribe(&c).await.ok(); }
            let w = need(ZWIFT_WRITE, "the controller handshake")?;
            let how = if w.properties.contains(CharPropFlags::WRITE) { WriteType::WithResponse } else { WriteType::WithoutResponse };
            p.write(&w, b"RideOn", how).await.map_err(why("The controller refused the handshake"))?;
        }
    }
    *had = true;
    out.send(json!({"ev": "connected", "id": id, "name": name, "kind": kind, "control": control.is_some()})).ok();
    resist.mark_changed();
    let mut check = tokio::time::interval(Duration::from_secs(3));
    let mut last = Vec::new();
    loop {
        tokio::select! {
            n = notes.next() => {
                let n = n.ok_or("Connection lost")?;
                if n.uuid == BIKE_DATA {
                    if let Some(d) = parse_bike(&n.value) { out.send(bike_json(&d)).ok(); }
                } else if n.uuid == TREADMILL_DATA {
                    if let Some(d) = parse_treadmill(&n.value) { out.send(treadmill_json(&d)).ok(); }
                } else if n.uuid == ROWER_DATA {
                    if let Some(d) = parse_rower(&n.value) { out.send(rower_json(&d)).ok(); }
                } else if n.uuid == PM5_STATUS {
                    if let Some(d) = parse_pm5_status(&n.value) { out.send(rower_json(&d)).ok(); }
                } else if n.uuid == HEART_DATA {
                    if let Some(b) = parse_heart_rate(&n.value) { out.send(json!({"ev": "hr", "bpm": b})).ok(); }
                } else if n.uuid == ZWIFT_EVENTS {
                    let dir = shifter.handle(&n.value);
                    if dir != 0 { out.send(json!({"ev": "shift", "dir": dir})).ok(); }
                } else if n.uuid == CONTROL && kind == "trainer" && n.value.len() >= 3 && n.value[0] == 0x80 && n.value[2] == 5 {
                    // "Control not permitted": another app took over, so ask again and resend.
                    if let Some(cp) = &control { p.write(cp, &[0], WriteType::WithResponse).await.ok(); last.clear(); resist.mark_changed(); }
                }
            }
            r = incline.changed(), if control.is_some() && kind == "treadmill" => {
                r.map_err(|_| "Closing")?;
                let want = *incline.borrow_and_update();
                if let Some(pct) = want {
                    let cp = control.as_ref().unwrap();
                    // Only incline, never speed, start or stop. Control isn't even asked for until it's needed.
                    if !asked { p.write(cp, &[0], WriteType::WithResponse).await.ok(); asked = true; }
                    p.write(cp, &encode_incline(pct.clamp(range.0.max(0.0), range.1)), WriteType::WithResponse).await.ok();
                    sleep(Duration::from_millis(300)).await;
                }
            }
            r = resist.changed(), if control.is_some() && kind == "trainer" => {
                r.map_err(|_| "Closing")?;
                let v = resist.borrow_and_update().clone();
                if v != last {
                    p.write(control.as_ref().unwrap(), &v, WriteType::WithResponse).await.map_err(why("Couldn't set the resistance"))?;
                    last = v;
                    sleep(Duration::from_millis(200)).await; // the CLIMB is slow, so don't flood it
                }
            }
            _ = check.tick() => if !p.is_connected().await.unwrap_or(false) { return Err("Connection lost".into()); }
        }
    }
}

fn bike_json(d: &BikeData) -> Value { json!({"ev": "bike", "power": d.power, "cadence": d.cadence, "speed": d.speed_kmh, "hr": d.heart_rate}) }

fn treadmill_json(d: &TreadmillData) -> Value { json!({"ev": "treadmill", "speed": d.speed_kmh, "incline": d.incline, "hr": d.heart_rate}) }
fn rower_json(d: &RowerData) -> Value { json!({"ev": "rower", "rate": d.rate, "split": d.split_s, "power": d.power, "hr": d.heart_rate}) }

/// A pretend device. The trainer reports the last resistance bytes it was sent, so tests can check them.
async fn fake_device(id: String, kind: String, name: String, out: Out, mut resist: watch::Receiver<Vec<u8>>, mut incline: watch::Receiver<Option<f64>>) {
    sleep(Duration::from_millis(300)).await;
    out.send(json!({"ev": "connected", "id": id, "name": name, "kind": kind, "control": kind == "trainer" || kind == "treadmill"})).ok();
    let mut shifter = Shifter::default();
    shifter.handle(&[55, 8, 1, 16, 1]);
    for n in 0u32.. {
        let wobble = (n * 7 % 11) as i16 - 5;
        match kind.as_str() {
            "trainer" => {
                let [pl, ph] = (190 + wobble).to_le_bytes();
                if let Some(d) = parse_bike(&[0x44, 0, 0xc4, 9, 176, 0, pl, ph]) { out.send(bike_json(&d)).ok(); }
                if resist.has_changed().unwrap_or(false) { out.send(json!({"ev": "sent", "bytes": resist.borrow_and_update().clone()})).ok(); }
            }
            "treadmill" => {
                let tilt = incline.borrow_and_update().unwrap_or(0.0);
                let [s0, s1] = (1000 + 4 * wobble).to_le_bytes();
                let [i0, i1] = ((tilt * 10.0).round() as i16).to_le_bytes();
                if let Some(d) = parse_treadmill(&[8, 0, s0, s1, i0, i1, 0, 0]) { out.send(treadmill_json(&d)).ok(); }
            }
            "rower" => { if let Some(d) = parse_rower(&[0x28, 0, 48, 0, 0, 125, 0, (180 + wobble) as u8, 0]) { out.send(rower_json(&d)).ok(); } }
            "hr" => { out.send(json!({"ev": "hr", "bpm": parse_heart_rate(&[0, (138 + wobble) as u8])})).ok(); }
            _ => if n % 20 == 10 {
                let dir = shifter.handle(&[55, 8, 0, 16, 1]);
                out.send(json!({"ev": "shift", "dir": dir})).ok();
                shifter.handle(&[55, 8, 1, 16, 1]);
            }
        }
        sleep(Duration::from_millis(500)).await;
    }
}
