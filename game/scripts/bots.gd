class_name Bots
extends Node3D
## Computer riders or runners to share the road with, each at their own steady power or pace.
## Riders use the same physics as you. Runners hold a pace, as you do on a treadmill.

const NAMES := ["Maya", "Tom", "Priya", "Callum", "Ines", "Owen", "Freya", "Dev"]
const KITS := [["d8342c", "3a0d0d", "f4f4f4"], ["f0b81e", "20242c", "20242c"], ["1e8f5a", "0c2f22", "d92b2b"], ["8a3fc0", "24103a", "2e86d8"], ["f2f2f2", "d8342c", "15181d"], ["18a5b8", "f2f2f2", "f0b81e"], ["ee6aa0", "3c1b3a", "f2f2f2"], ["2b3140", "9bd03c", "9bd03c"]]
const PACES := [9.4, 11.2, 6.2, 8.0, 12.6, 5.2, 10.2, 7.1] ## km/h
var sport := "Ride"
var route: Route
var list: Array[Dictionary] = []


func set_sport(s: String, near: float) -> void:
	if s == sport: return
	sport = s
	var n := list.size()
	set_count(0, near)
	set_count(n, near)


func set_count(n: int, near: float) -> void:
	while list.size() > n: list.pop_back().node.queue_free()
	while list.size() < n:
		var i := list.size()
		var k: Array = KITS[i]
		var r: Node3D = Runner.new(Color(k[0]), Color(k[1]), Color(k[2])) if sport == "Run" else Rider.new(Color(k[0]), Color(k[1]), Color(k[2]), Color("f4f6f8") if i % 2 else Color("1b1e24"))
		add_child(r)
		list.append({name = NAMES[i], colour = k[0], node = r, watts = 135 + (i * 53) % 120, pace = PACES[i], kg = 68.0 + (i * 17) % 22, d = near + 14.0 + i * 19.0, v = 6.0, x = -1.7, t = i * 3.1})


func restart() -> void: for i in list.size(): list[i].d = 12.0 + i * 7.0


## Move everyone, keeping clear of `me` (the player's distance and sideways position).
func advance(dt: float, moving: bool, me: float, me_x: float) -> void:
	for b in list:
		if moving and sport == "Run":
			b.t += dt
			b.v = b.pace / 3.6 * (1.0 + 0.03 * sin(b.t * 0.11) - clampf(route.grade(b.d), -4, 8) * 0.012)
			b.d += b.v * dt
		elif moving:
			b.t += dt
			var push: float = b.watts * (1.0 + 0.09 * sin(b.t * 0.11) + 0.05 * sin(b.t * 0.37)) * (1.12 if route.grade(b.d) > 3 else 1.0)
			b.v = Physics.step(b.v, push, route.grade(b.d), minf(dt, 0.1), b.kg + 8.5)
			b.d += b.v * dt
		# Keep left; pull out to pass anyone just ahead.
		var want := -2.35
		for o in list + [{d = me, x = me_x, v = 0.0}]:
			if is_same(o, b): continue
			var gap: float = o.d - b.d
			if gap > -2.2 and gap < 7.0 and absf(o.x - want) < 0.95: want = o.x + 1.05
		b.x = move_toward(b.x, minf(want, 1.2), dt * 0.8)
		_place(b, dt if moving else 0.0)


func _place(b: Dictionary, dt: float) -> void:
	var f := route.heading(b.d)
	var n: Node3D = b.node
	n.position = route.at(b.d) + f.cross(Vector3.UP).normalized() * b.x + Vector3(0, 0.005, 0)
	n.basis = Basis.looking_at(f, Vector3.UP)
	var near := get_viewport().get_camera_3d() == null or n.global_position.distance_to(get_viewport().get_camera_3d().global_position) < 500.0
	n.visible = near
	if not near: return
	if n is Runner: n.animate(dt, b.v, route.grade(b.d) / 100.0)
	else: n.animate(dt, b.v * dt, 82.0 + 8.0 * sin(b.kg), clampf(b.v * b.v * route.bend(b.d) / 9.81, -0.5, 0.5), 0.3)
