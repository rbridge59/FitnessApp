class_name Fit
## Writes a ride, run or row as a .FIT file that Garmin Connect, Strava and the web app accept.

const EPOCH := 631065600 # seconds from 1970 to the FIT start date, 31 Dec 1989
const SIZE := {0x00: 1, 0x02: 1, 0x84: 2, 0x85: 4, 0x86: 4, 0x8C: 4, 0x83: 2}
const CRC := [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400]

const SPORT := {"Ride": [2, 58], "Run": [1, 58], "Row": [15, 14]} ## sport and sub-sport: 58 virtual, 14 indoor rowing
static var _b: StreamPeerBuffer


static func crc(data: PackedByteArray) -> int:
	var c := 0
	for v in data:
		var t: int = CRC[c & 15]
		c = ((c >> 4) & 0xFFF) ^ t ^ CRC[v & 15]
		t = CRC[c & 15]
		c = ((c >> 4) & 0xFFF) ^ t ^ CRC[(v >> 4) & 15]
	return c


static func _define(local: int, num: int, fields: Array) -> void:
	_b.put_u8(0x40 | local)
	_b.put_u8(0)
	_b.put_u8(0)
	_b.put_u16(num)
	_b.put_u8(fields.size())
	for f: Array in fields:
		_b.put_u8(f[0])
		_b.put_u8(SIZE[f[1]])
		_b.put_u8(f[1])


static func _put(type: int, v: Variant) -> void:
	# A missing value is stored as the format's "no data" number.
	match type:
		0x00, 0x02: _b.put_u8(0xFF if v == null else clampi(roundi(v), 0, 254))
		0x84: _b.put_u16(0xFFFF if v == null else clampi(roundi(v), 0, 0xFFFE))
		0x85: _b.put_32(0x7FFFFFFF if v == null else roundi(v))
		0x86: _b.put_u32(0xFFFFFFFF if v == null else roundi(v))
		0x8C: _b.put_u32(0 if v == null else roundi(v))


static func _message(local: int, num: int, fields: Array) -> void:
	_define(local, num, fields)
	_data(local, fields)


static func _data(local: int, fields: Array) -> void:
	_b.put_u8(local)
	for f: Array in fields: _put(f[1], f[2])


## samples: [{t (unix), d, v, alt, lat, lon, power, cad, hr}] one per second
static func encode(samples: Array, moving_s: float, ascent: float, sport: String, kcal: float) -> PackedByteArray:
	_b = StreamPeerBuffer.new()
	var t0: int = samples[0].t - EPOCH
	var t1: int = samples[-1].t - EPOCH
	_message(0, 0, [[0, 0x00, 4], [1, 0x84, 255], [2, 0x84, 1], [3, 0x8C, 1234], [4, 0x86, t0]]) # file: activity
	_message(1, 21, [[253, 0x86, t0], [0, 0x00, 0], [1, 0x00, 0]]) # timer start
	var first := true
	for s: Dictionary in samples:
		var semi := 2147483648.0 / 180.0
		var f := [[253, 0x86, s.t - EPOCH], [0, 0x85, s.lat * semi], [1, 0x85, s.lon * semi], [2, 0x84, (s.alt + 500.0) * 5.0], [5, 0x86, s.d * 100.0], [6, 0x84, s.v * 1000.0], [7, 0x84, s.power], [4, 0x02, s.cad], [3, 0x02, s.hr]]
		if first: _define(2, 20, f)
		first = false
		_data(2, f)
	_message(1, 21, [[253, 0x86, t1], [0, 0x00, 0], [1, 0x00, 4]]) # timer stop
	var stat := func(k: String) -> Array:
		var v := samples.map(func(s: Dictionary) -> Variant: return s[k]).filter(func(x: Variant) -> bool: return x != null)
		if v.is_empty(): return [null, null]
		return [v.reduce(func(a: float, b: float) -> float: return a + b, 0.0) / v.size(), v.max()]
	var p: Array = stat.call("power")
	var h: Array = stat.call("hr")
	var c: Array = stat.call("cad")
	var dist: float = samples[-1].d * 100.0
	var gone := (t1 - t0) * 1000.0
	_message(3, 19, [[253, 0x86, t1], [2, 0x86, t0], [7, 0x86, gone], [8, 0x86, moving_s * 1000.0], [9, 0x86, dist], [254, 0x84, 0], [11, 0x84, kcal], [13, 0x84, dist / 100.0 / maxf(moving_s, 1) * 1000.0], [15, 0x02, h[0]], [16, 0x02, h[1]], [17, 0x02, c[0]], [19, 0x84, p[0]], [20, 0x84, p[1]], [21, 0x84, ascent], [25, 0x00, SPORT[sport][0]]])
	_message(4, 18, [[253, 0x86, t1], [2, 0x86, t0], [7, 0x86, gone], [8, 0x86, moving_s * 1000.0], [9, 0x86, dist], [254, 0x84, 0], [11, 0x84, kcal], [14, 0x84, dist / 100.0 / maxf(moving_s, 1) * 1000.0], [16, 0x02, h[0]], [17, 0x02, h[1]], [18, 0x02, c[0]], [20, 0x84, p[0]], [21, 0x84, p[1]], [22, 0x84, ascent], [25, 0x84, 0], [26, 0x84, 1], [5, 0x00, SPORT[sport][0]], [6, 0x00, SPORT[sport][1]]])
	_message(5, 34, [[253, 0x86, t1], [0, 0x86, moving_s * 1000.0], [1, 0x84, 1], [2, 0x00, 0], [3, 0x00, 26], [4, 0x00, 1]])
	var body := _b.data_array
	var h2 := StreamPeerBuffer.new()
	h2.put_u8(14)
	h2.put_u8(0x20)
	h2.put_u16(2132)
	h2.put_u32(body.size())
	h2.put_data(".FIT".to_ascii_buffer())
	h2.put_u16(crc(h2.data_array))
	var out := h2.data_array + body
	var end := StreamPeerBuffer.new()
	end.put_u16(crc(out))
	return out + end.data_array
