//! Byte formats for smart trainers (FTMS), heart rate straps and Zwift controllers.
//! Mirrors src/ble/*.ts in the web app; keep the two in step.
use std::collections::HashMap;

#[derive(Default, Debug, PartialEq, Clone, Copy)]
pub struct BikeData {
    pub speed_kmh: Option<f32>,
    pub cadence: Option<f32>,
    pub power: Option<i16>,
    pub heart_rate: Option<u8>,
}

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn u8(&mut self) -> Option<u8> { let v = *self.0.first()?; self.0 = &self.0[1..]; Some(v) }
    fn u16(&mut self) -> Option<u16> { Some(u16::from_le_bytes([self.u8()?, self.u8()?])) }
    fn skip(&mut self, n: usize) -> Option<()> { self.0 = self.0.get(n..)?; Some(()) }
}

/// Indoor Bike Data (0x2AD2). Returns None when the message is cut short.
pub fn parse_bike(b: &[u8]) -> Option<BikeData> {
    let mut r = Reader(b);
    let flags = r.u16()?;
    let has = |bit: u8| flags & (1 << bit) != 0;
    let mut d = BikeData::default();
    if !has(0) { d.speed_kmh = Some(r.u16()? as f32 / 100.0); } // bit 0 is "more data": clear means speed is present
    if has(1) { r.skip(2)?; }
    if has(2) { d.cadence = Some(r.u16()? as f32 / 2.0); }
    if has(3) { r.skip(2)?; }
    if has(4) { r.skip(3)?; }
    if has(5) { r.skip(2)?; }
    if has(6) { d.power = Some(r.u16()? as i16); }
    if has(7) { r.skip(2)?; }
    if has(8) { r.skip(5)?; }
    if has(9) { d.heart_rate = Some(r.u8()?); }
    Some(d)
}

/// Heart Rate Measurement (0x2A37).
pub fn parse_heart_rate(b: &[u8]) -> Option<u16> {
    let mut r = Reader(b);
    if r.u8()? & 1 == 1 { r.u16() } else { r.u8().map(u16::from) }
}

/// "Set Indoor Bike Simulation Parameters" (op 0x11). The KICKR passes the gradient on to its CLIMB.
pub fn encode_sim(grade_pct: f64, crr: f64, cw: f64) -> Vec<u8> {
    let g = (grade_pct.clamp(-40.0, 40.0) * 100.0).round() as i16;
    let [lo, hi] = g.to_le_bytes();
    vec![0x11, 0, 0, lo, hi, (crr.clamp(0.0, 0.0255) * 10000.0).round() as u8, (cw.clamp(0.0, 2.55) * 100.0).round() as u8]
}

/// "Set Target Power" (op 0x05).
pub fn encode_erg(watts: f64) -> Vec<u8> {
    let [lo, hi] = (watts.clamp(0.0, 2000.0).round() as i16).to_le_bytes();
    vec![0x05, lo, hi]
}

/// Varint fields of a protobuf message (all the controller buttons use these).
fn varints(b: &[u8]) -> Option<Vec<(u64, u64)>> {
    let mut i = 0;
    let mut next = || -> Option<Option<(u64, u64)>> {
        fn varint(b: &[u8], i: &mut usize) -> Option<u64> {
            let (mut v, mut shift) = (0u64, 0);
            loop {
                let x = *b.get(*i)?; *i += 1;
                if shift < 64 { v |= ((x & 0x7f) as u64) << shift; }
                shift += 7;
                if x & 0x80 == 0 { return Some(v); }
            }
        }
        if i >= b.len() { return None; }
        let tag = varint(b, &mut i)?;
        match tag & 7 {
            0 => Some(Some((tag >> 3, varint(b, &mut i)?))),
            1 => { i += 8; Some(None) }
            2 => { let n = varint(b, &mut i)? as usize; i = i.checked_add(n)?; Some(None) }
            5 => { i += 4; Some(None) }
            _ => None,
        }
    };
    let mut out = vec![];
    while let Some(f) = next() { out.extend(f); }
    Some(out)
}

/// Turns Zwift Click / Play / Ride button messages into gear changes.
/// Every listed signal reads 1 at rest and 0 while pressed.
#[derive(Default)]
pub struct Shifter { signals: HashMap<String, u64> }
const UP: [&str; 4] = ["55.1", "7.R.6", "7.R.2", "35.1.b13"];
const DOWN: [&str; 4] = ["55.2", "7.L.6", "7.R.5", "35.1.b14"];

impl Shifter {
    /// Returns +1, -1 or 0 for one notification.
    pub fn handle(&mut self, b: &[u8]) -> i32 {
        let Some((&kind, body)) = b.split_first() else { return 0 };
        if !matches!(kind, 7 | 35 | 55) { return 0; }
        let Some(fields) = varints(body) else { return 0 };
        let mut now = self.signals.clone();
        if kind == 7 {
            let side = if fields.iter().any(|f| *f == (1, 0)) { "R" } else { "L" };
            for (f, v) in fields { if (2..=7).contains(&f) { now.insert(format!("7.{side}.{f}"), v); } }
        } else {
            for (f, v) in fields {
                if v <= 1 { now.insert(format!("{kind}.{f}"), v); }
                else if v >= 256 { for bit in 0..32 { now.insert(format!("{kind}.{f}.b{bit}"), (v >> bit) & 1); } }
            }
        }
        let pressed = |m: &HashMap<String, u64>, k: &str| m.get(k) == Some(&0);
        let edge = |list: &[&str]| list.iter().any(|k| pressed(&now, k) && !pressed(&self.signals, k));
        let dir = edge(&UP) as i32 - edge(&DOWN) as i32;
        self.signals = now;
        dir
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bike_data() {
        // speed 25.00 km/h, cadence 90, power 200 W
        let d = parse_bike(&[0x44, 0, 0xc4, 0x09, 0xb4, 0, 0xc8, 0]).unwrap();
        assert_eq!((d.speed_kmh, d.cadence, d.power, d.heart_rate), (Some(25.0), Some(90.0), Some(200), None));
        // everything present
        let d = parse_bike(&[0xfe, 0x03, 0xc4, 9, 0, 0, 0xb4, 0, 0, 0, 1, 2, 3, 5, 0, 0xfa, 0, 0, 0, 1, 2, 3, 4, 5, 142]).unwrap();
        assert_eq!((d.power, d.heart_rate), (Some(250), Some(142)));
        assert_eq!(parse_bike(&[0x44, 0, 0xc4]), None);
        assert_eq!(parse_bike(&[]), None);
    }

    #[test]
    fn heart_rate() {
        assert_eq!(parse_heart_rate(&[0, 72]), Some(72));
        assert_eq!(parse_heart_rate(&[1, 0x2c, 1]), Some(300));
        assert_eq!(parse_heart_rate(&[0]), None);
    }

    #[test]
    fn control() {
        assert_eq!(encode_sim(5.5, 0.004, 0.51), [0x11, 0, 0, 0x26, 0x02, 40, 51]);
        assert_eq!(encode_sim(-2.0, 0.004, 0.51)[3..5], [0x38, 0xff]);
        assert_eq!(encode_sim(99.0, 1.0, 9.0), [0x11, 0, 0, 0xa0, 0x0f, 255, 255]);
        assert_eq!(encode_erg(250.0), [5, 250, 0]);
    }

    #[test]
    fn shifting() {
        let mut s = Shifter::default();
        assert_eq!(s.handle(&[55, 0x08, 1, 0x10, 1]), 0); // Click at rest
        assert_eq!(s.handle(&[55, 0x08, 0, 0x10, 1]), 1); // plus pressed
        assert_eq!(s.handle(&[55, 0x08, 0, 0x10, 1]), 0); // held: no repeat
        assert_eq!(s.handle(&[55, 0x08, 1, 0x10, 0]), -1);
        assert_eq!(s.handle(&[55, 0x08]), 0); // cut short
        assert_eq!(s.handle(&[21]), 0);
    }
}
