class_name Hud
extends Control
## Everything drawn over the ride: numbers, gradient, map, height profile, riders nearby and messages.

const INK := Color(0.04, 0.07, 0.12, 0.72)
const SOFT := Color(0.72, 0.79, 0.87)
const ORANGE := Color("f26b1d")

var ride: Ride
var bots: Array = []
var ftp := 200.0
var _font: Font
var _bold: Font
var _profile := PackedVector2Array()
var _map := PackedVector2Array()
var _low := 1e9
var _high := -1e9
var _toast := ""
var _toast_left := 0.0
var _place := ""


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE
	_font = ThemeDB.fallback_font
	resized.connect(queue_redraw)
	var b := FontVariation.new()
	b.base_font = _font
	b.variation_embolden = 0.7
	_bold = b
	use_route()


## Call when the route changes.
func use_route() -> void:
	_profile.clear()
	_map.clear()
	_low = 1e9
	_high = -1e9
	_place = ""
	var n := 240
	var lo := Vector2(1e9, 1e9)
	var hi := -lo
	for i in n + 1:
		var p := ride.route.at(ride.route.length * i / n)
		_profile.append(Vector2(float(i) / n, p.y))
		_map.append(Vector2(p.x, p.z))
		_low = minf(_low, p.y)
		_high = maxf(_high, p.y)
		lo = lo.min(_map[i])
		hi = hi.max(_map[i])
	for i in _map.size(): _map[i] = _map_point(_map[i], lo, hi)
	set_meta("lo", lo)
	set_meta("hi", hi)


static func _map_point(p: Vector2, lo: Vector2, hi: Vector2) -> Vector2: return (p - (lo + hi) / 2) / (hi.x - lo.x)


func say(text: String, seconds := 4.0) -> void:
	_toast = text
	_toast_left = seconds


func _process(dt: float) -> void:
	_toast_left -= dt
	var place := ride.route.place(ride.distance)
	if ride.riding and place != _place:
		if _place != "": say(place, 3.0)
		_place = place
	queue_redraw()


func _box(r: Rect2, colour := INK, radius := 14) -> void:
	var s := StyleBoxFlat.new()
	s.bg_color = colour
	s.set_corner_radius_all(radius)
	s.anti_aliasing = true
	draw_style_box(s, r)


func _text(at: Vector2, s: String, size_: int, colour := Color.WHITE, align := HORIZONTAL_ALIGNMENT_LEFT, bold := false) -> float:
	var f := _bold if bold else _font
	var w := f.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, size_).x
	if align == HORIZONTAL_ALIGNMENT_CENTER: at.x -= w / 2
	elif align == HORIZONTAL_ALIGNMENT_RIGHT: at.x -= w
	draw_string(f, at, s, HORIZONTAL_ALIGNMENT_LEFT, -1, size_, colour)
	return w


static func clock(s: float) -> String:
	var t := int(s)
	return "%d:%02d:%02d" % [t / 3600, t / 60 % 60, t % 60] if t >= 3600 else "%02d:%02d" % [t / 60, t % 60]


## Minutes and seconds per km at a speed in m/s.
static func pace(v: float) -> String: return "%d:%02d" % [int(roundf(1000.0 / v)) / 60, int(roundf(1000.0 / v)) % 60] if v > 0.4 else "–"


static func zone_colour(watts: float, ftp := 200.0) -> Color:
	var r := watts / ftp
	for z: Array in [[0.6, "9aa7b5"], [0.76, "3d9be9"], [0.9, "43b86a"], [1.05, "f2c230"], [1.19, "f28a1d"]]: if r < z[0]: return Color(z[1] as String)
	return Color("e8402a")


static func grade_colour(g: float) -> Color:
	if g < 1.5: return Color("4fb3d9") if g < -1.5 else Color("58b86c")
	return Color("e9c23a") if g < 4 else Color("ee8a2c") if g < 6.5 else Color("dd3d30")


## Minutes and seconds per 500 m, the way rowers count.
static func split(v: float) -> String: return Workout.split_text(500.0 / v) if v > 0.8 else "–"


func _draw() -> void:
	var w := size.x
	var h := size.y
	# Power, cadence, heart rate, gear
	var run := ride.sport == "Run"
	var row := ride.sport == "Row"
	var watts := ride.shown_power()
	_box(Rect2(28, 28, 300, 208))
	_box(Rect2(28, 28, 8, 208), Color("43b86a") if run else Color("3d9be9") if row else zone_colour(watts, ftp), 4)
	var x := 56.0 + _text(Vector2(56, 124), pace(ride.speed) if run else split(ride.speed) if row else str(watts), 84, Color.WHITE, 0, true)
	_text(Vector2(x + 8, 122), "/km" if run else "/500 m" if row else "W", 34 if not row else 26, SOFT)
	if ride.sport == "Ride": _text(Vector2(312, 60), "%.1f W/kg" % (watts / ride.rider_kg), 20, SOFT, HORIZONTAL_ALIGNMENT_RIGHT)
	var hr := ride.devices.heart_rate if ride.devices else 0
	var beats := [146, str(hr) if hr > 0 else "–", "bpm"]
	var cells := [[56, str(roundi(ride.cadence)) if ride.cadence > 0 else "–", "rpm"], beats, [236, str(ride.gear), "gear"]]
	if run: cells = [[56, "%.1f" % ride.devices.belt_incline if ride.devices.has("treadmill") else "–", "incline"], beats, [236, str(roundi(ride.calories())), "kcal"]]
	if row: cells = [[56, str(roundi(ride.cadence)) if ride.cadence > 0 else "–", "strokes"], beats, [236, str(watts), "watts"]]
	for c: Array in cells:
		_text(Vector2(c[0], 184), c[1], 40, Color.WHITE, 0, true)
		_text(Vector2(c[0], 214), c[2], 19, SOFT)
	# Speed, distance, height gained, time
	var cx := w / 2
	_box(Rect2(cx - 330, 28, 660, 92))
	var cols := [["%.1f" % (ride.speed * 3.6), "km/h"], ["%.2f" % (ride.distance / 1000.0), "km"], [str(roundi(ride.climbed)), "m climbed"], [clock(ride.moving), "time"]]
	if row: cols[2] = [str(roundi(ride.calories())), "kcal"]
	for i in 4:
		_text(Vector2(cx - 247 + i * 165, 76), cols[i][0], 42, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER, true)
		_text(Vector2(cx - 247 + i * 165, 104), cols[i][1], 18, SOFT, HORIZONTAL_ALIGNMENT_CENTER)
	if ride.workout: _draw_workout(Rect2(28, 252, 300, 176))
	_draw_map(Rect2(w - 348, 28, 320, 208))
	_draw_riders(Vector2(w - 348, 252))
	if row: _draw_river(Rect2(28, h - 126, w - 56, 98))
	else: _draw_profile(Rect2(28, h - 150, w - 56, 122))
	if _toast_left > 0:
		var a := clampf(_toast_left * 2.0, 0, 1)
		var tw := _bold.get_string_size(_toast, HORIZONTAL_ALIGNMENT_LEFT, -1, 34).x
		_box(Rect2(cx - tw / 2 - 34, 142, tw + 68, 62), Color(INK, INK.a * a))
		_text(Vector2(cx, 185), _toast, 34, Color(1, 1, 1, a), HORIZONTAL_ALIGNMENT_CENTER, true)
	if not ride.riding: _text(Vector2(cx, h - 178), "Press Esc for the menu", 24, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)


func _draw_workout(r: Rect2) -> void:
	var n := ride.workout.now()
	_box(r)
	var at := r.position
	if n.is_empty():
		_text(at + Vector2(24, 48), "Workout finished", 26, Color.WHITE, 0, true)
		return
	var tilt: float = n.step.get("incline", 0.0)
	_text(at + Vector2(24, 38), n.step.label + (", %d%% incline" % tilt if tilt > 0.0 else ""), 20, SOFT)
	_text(at + Vector2(276, 38), clock(ceilf(n.left)), 26, Color.WHITE, HORIZONTAL_ALIGNMENT_RIGHT, true)
	var run: bool = n.step.has("kmh")
	var row: bool = n.step.has("split")
	var now: float = ride.speed * 3.6 if run else 500.0 / maxf(ride.speed, 0.5) if row else float(ride.shown_power())
	var off := absf(now - n.target) / maxf(n.target, 1.0)
	var x := _text(at + Vector2(24, 92), "%.1f" % n.target if run else Workout.split_text(n.target) if row else str(roundi(n.target)), 50, Color("6fd68a") if off < 0.06 else Color("f2c230"), 0, true)
	_text(at + Vector2(32 + x, 92), "km/h" if run else "at %d" % n.step.spm if row else "W", 24, SOFT)
	_text(at + Vector2(24, 122), "Next: %s, %s" % [n.next.label, Workout.target_text(n.next)] if n.next else "Last step", 18, SOFT)
	# The whole workout as bars, with the part done filled in
	var top := 1.0
	for s: Dictionary in ride.workout.steps: top = maxf(top, Workout.effort(s))
	var left := at.x + 24
	for i in ride.workout.steps.size():
		var s: Dictionary = ride.workout.steps[i]
		var w: float = s.seconds / ride.workout.length * 252.0
		var h: float = 6.0 + 24.0 * Workout.effort(s) / top
		draw_rect(Rect2(left, r.end.y - 12 - h, maxf(w - 1.0, 1.0), h), ORANGE if i == n.index else Color(1, 1, 1, 0.65 if i < n.index else 0.28))
		left += w


func _draw_map(r: Rect2) -> void:
	_box(r)
	var pts := PackedVector2Array()
	for p in _map: pts.append(r.get_center() + p * (r.size.x - 50))
	draw_polyline(pts, Color(0, 0, 0, 0.5), 9, true)
	draw_polyline(pts, Color(0.92, 0.95, 0.98), 4.5, true)
	var spot := func(d: float) -> Vector2:
		var p := ride.route.at(d)
		return r.get_center() + _map_point(Vector2(p.x, p.z), get_meta("lo"), get_meta("hi")) * (r.size.x - 50)
	for b: Dictionary in bots: draw_circle(spot.call(b.d), 5, Color(b.colour), true, -1, true)
	draw_circle(spot.call(ride.distance), 10, Color.WHITE, true, -1, true)
	draw_circle(spot.call(ride.distance), 7, ORANGE, true, -1, true)
	_text(r.position + Vector2(16, r.size.y - 14), ride.route.place(ride.distance), 18, SOFT)


func _draw_riders(at: Vector2) -> void:
	if bots.is_empty(): return
	var rows := bots.map(func(b: Dictionary) -> Dictionary: return {name = b.name, gap = b.d - ride.distance, v = b.v, w = b.watts})
	rows.append({name = "You", gap = 0.0, v = ride.speed, w = ride.shown_power(), me = true})
	rows.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.gap > b.gap)
	_box(Rect2(at, Vector2(320, 16 + rows.size() * 34)))
	for i in rows.size():
		var y := at.y + 34 + i * 34
		var me: bool = rows[i].has("me")
		if me: _box(Rect2(at.x + 8, y - 25, 304, 34), ORANGE, 8)
		_text(Vector2(at.x + 20, y), rows[i].name, 20, Color.WHITE, 0, me)
		_text(Vector2(at.x + 210, y), pace(rows[i].v) if ride.sport == "Run" else split(rows[i].v) if ride.sport == "Row" else "%d W" % rows[i].w, 18, Color.WHITE if me else SOFT, HORIZONTAL_ALIGNMENT_RIGHT)
		if not me:
			var g: float = rows[i].gap
			_text(Vector2(at.x + 302, y), ("%+d m" % roundi(g)) if absf(g) < 1000 else "%+.1f km" % (g / 1000), 18, SOFT, HORIZONTAL_ALIGNMENT_RIGHT)


## The loop as a straight line, with the bridges you row under.
func _draw_river(r: Rect2) -> void:
	_box(r)
	var a := Rect2(r.position + Vector2(30, 0), r.size - Vector2(60, 0))
	var y := r.position.y + 62
	var here := fposmod(ride.distance, ride.route.length) / ride.route.length
	draw_line(Vector2(a.position.x, y), Vector2(a.end.x, y), Color("3d9be9", 0.35), 10, true)
	draw_line(Vector2(a.position.x, y), Vector2(a.position.x + here * a.size.x, y), Color("3d9be9"), 10, true)
	var marks := []
	for b: Dictionary in ride.route.bridges: for p: float in b.passedAt: marks.append([p / ride.route.length, b.name.trim_suffix(" Bridge").replace(" Railway", " Rail"), b.name])
	marks.sort_custom(func(m: Array, n: Array) -> bool: return m[0] < n[0])
	var next: Array = marks[0]
	for m: Array in marks:
		if m[0] > here:
			next = m
			break
	var clear := a.position.x - 20
	for m: Array in marks:
		var x: float = a.position.x + m[0] * a.size.x
		draw_line(Vector2(x, y - 11), Vector2(x, y + 11), Color.WHITE if m[0] > here else SOFT, 4)
		# Bridges stand close together, so leave out names that would overlap.
		var tw := _font.get_string_size(m[1], HORIZONTAL_ALIGNMENT_LEFT, -1, 16).x
		if x - tw / 2 > clear and m != next:
			_text(Vector2(x, y + 29), m[1], 16, SOFT, HORIZONTAL_ALIGNMENT_CENTER)
			clear = x + tw / 2 + 14
	var gap := fposmod(next[0] - here, 1.0) * ride.route.length
	_text(r.position + Vector2(30, 32), "%s in %d m" % [next[2], roundi(gap / 10.0) * 10], 22, Color.WHITE, 0, true)
	draw_circle(Vector2(a.position.x + here * a.size.x, y), 10, Color.WHITE, true, -1, true)
	draw_circle(Vector2(a.position.x + here * a.size.x, y), 7, ORANGE, true, -1, true)


func _draw_profile(r: Rect2) -> void:
	_box(r)
	var g := ride.grade
	_box(Rect2(r.position, Vector2(150, r.size.y)), Color(grade_colour(g), 0.92))
	_text(r.position + Vector2(75, 66), "%.1f%%" % (g if absf(g) >= 0.05 else 0.0), 44, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER, true)
	_text(r.position + Vector2(75, 96), "gradient", 18, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)
	var a := Rect2(r.position + Vector2(170, 14), r.size - Vector2(190, 26))
	var y := func(m: float) -> float: return a.end.y - (m - _low + 4) / (_high - _low + 8) * a.size.y
	var here := fposmod(ride.distance, ride.route.length) / ride.route.length
	for i in _profile.size() - 1:
		var p := _profile[i]
		var q := _profile[i + 1]
		var slope := (q.y - p.y) / ((q.x - p.x) * ride.route.length) * 100.0
		var c := Color(grade_colour(slope), 0.95 if p.x > here else 0.35)
		draw_colored_polygon(PackedVector2Array([Vector2(a.position.x + p.x * a.size.x, a.end.y), Vector2(a.position.x + p.x * a.size.x, y.call(p.y)), Vector2(a.position.x + q.x * a.size.x, y.call(q.y)), Vector2(a.position.x + q.x * a.size.x, a.end.y)]), c)
	var at := Vector2(a.position.x + here * a.size.x, y.call(ride.route.at(ride.distance).y))
	draw_line(Vector2(at.x, a.position.y), Vector2(at.x, a.end.y), Color.WHITE, 2, true)
	draw_circle(at, 9, Color.WHITE, true, -1, true)
	draw_circle(at, 6, ORANGE, true, -1, true)
