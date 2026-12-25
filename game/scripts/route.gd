class_name Route
## The shared route file (shared/routes/british-coast.json), looked up by distance ridden.

var name: String
var length: float
var ascent: float
var zones: Array
var _p := PackedVector3Array()
var _step: float

const PLACES := {"village": "Village", "beach": "Sea front", "cliffs": "Chalk cliffs", "downs": "The downs", "woods": "Woods", "river": "River bridge", "farmland": "Farm lanes"}


func _init() -> void:
	var r: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://gen/route.json"))
	name = r.name
	length = r.lengthM
	ascent = r.ascentM
	zones = r.zones
	for p: Dictionary in r.points: _p.append(Vector3(p.x, p.z, -p.y))
	_p.remove_at(_p.size() - 1) # the last point repeats the first
	_step = length / _p.size()


## Smooth position on the centre line, `d` metres from the start; wraps round the loop.
func at(d: float) -> Vector3:
	var u := fposmod(d, length) / _step
	var i := int(u)
	var n := _p.size()
	return _p[i % n].cubic_interpolate(_p[(i + 1) % n], _p[posmod(i - 1, n)], _p[(i + 2) % n], u - i)


func heading(d: float) -> Vector3: return (at(d + 1.0) - at(d - 1.0)).normalized()


## Gradient in percent over a short stretch, so the CLIMB moves smoothly.
func grade(d: float, window := 12.0) -> float:
	var a := at(d - window / 2)
	var b := at(d + window / 2)
	return (b.y - a.y) / window * 100.0


## How sharply the road turns, in 1/metres; positive bends right.
func bend(d: float) -> float:
	var a := heading(d - 4.0)
	var b := heading(d + 4.0)
	return -Vector2(a.x, a.z).angle_to(Vector2(b.x, b.z)) / -8.0


func place(d: float) -> String:
	d = fposmod(d, length)
	for z: Dictionary in zones:
		if (d >= z.from and d < z.to) or (z.from > z.to and (d >= z.from or d < z.to)): return PLACES.get(z.type, z.type)
	return ""


func lat_lon(d: float) -> Vector2:
	var p := at(d)
	return Vector2(50.76 - p.z / 111320.0, 0.15 + p.x / (111320.0 * cos(deg_to_rad(50.76))))
