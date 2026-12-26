class_name London
extends Node3D
## Central London along the Thames, from the shapes made by tools/london.mjs. World adds the trees and lamps.

const PODS := 32
const ROADS := ["lambeth", "westminster", "waterloo", "blackfriars", "southwark", "london", "tower"]
var water: MeshInstance3D
var _wheel := Node3D.new()
var _pods: Array[Node3D] = []
var _radius := 0.0
var _traffic: Array[Dictionary] = []
var _land := 0.0
var _time := 0.0


func build() -> void:
	for file: String in ["london_still.bin", "london_city.bin"]:
		for m in Pack.meshes(file): _add(self, m)
	var plane := PlaneMesh.new()
	plane.size = Vector2(5600, 3300)
	water = MeshInstance3D.new()
	water.mesh = plane
	water.position = Vector3(1950, 0, -400)
	water.material_override = Mats.shader("thames", {waves_n = Pack.texture("waves_n.png"), noise_t = Pack.texture("noise.png")})
	water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(water)
	var models := {}
	for m in Pack.meshes("london_moving.bin"):
		if not models.has(m.name): models[m.name] = []
		models[m.name].append(m)
	_eye(models)
	_buses(models)


static func _add(to: Node3D, m: Dictionary) -> void:
	var n := MeshInstance3D.new()
	n.mesh = m.mesh
	n.material_override = Mats.get_mat(m.material)
	if m.material in ["london_street", "london_lawn", "london_lamp"]: n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	to.add_child(n)


func _eye(models: Dictionary) -> void:
	var info: Dictionary = Pack.json("london.json").eye
	var eye := Node3D.new()
	eye.position = Vector3(info.at[0], info.at[1], info.at[2])
	eye.rotation.y = info.turn
	add_child(eye)
	_radius = info.radius
	eye.add_child(_wheel)
	for m: Dictionary in models.eye_legs: _add(eye, m)
	for m: Dictionary in models.wheel: _add(_wheel, m)
	for i in PODS:
		var pod := Node3D.new()
		for m: Dictionary in models.pod: _add(pod, m)
		eye.add_child(pod)
		_pods.append(pod)


func _buses(models: Dictionary) -> void:
	var map := Pack.json("thames.json")
	_land = map.landLevel
	for b: Dictionary in map.bridges:
		if b.key not in ROADS: continue
		var from := Vector3(b.left[0], 0, -b.left[1])
		var to := Vector3(b.right[0], 0, -b.right[1])
		for k in 5:
			var n := Node3D.new()
			for m: Dictionary in models.bus if k % 5 < 3 else models.cab: _add(n, m)
			add_child(n)
			_traffic.append({node = n, from = from, way = (to - from).normalized(), length = from.distance_to(to), deck = b.deckM, side = minf(5.0, b.widthM / 2.0 - 2.6), dir = 1.0 if k % 2 else -1.0, off = fposmod(sin(_traffic.size() * 12.9) * 43758.5, 1.0) * 400.0})


func _process(dt: float) -> void:
	if not is_visible_in_tree(): return
	_time += dt
	_wheel.rotation.x = _time * 0.02
	for i in _pods.size():
		var a := float(i) / PODS * TAU + _time * 0.02
		_pods[i].position = Vector3(0, cos(a), sin(a)) * _radius
	for t in _traffic:
		# Over the bridge and 60 m of road at each end, then round again.
		var span: float = t.length + 120.0
		var s: float = fposmod(_time * 6.5 + t.off, span) - 60.0
		var d: float = s if t.dir > 0 else t.length - s
		var over := maxf(0.0, maxf(-d, d - t.length))
		var n: Node3D = t.node
		var across: Vector3 = t.way.cross(Vector3.UP) * -t.side * t.dir # keep left
		n.position = t.from + t.way * d + across + Vector3(0, t.deck - over / 62.0 * (t.deck - _land) + 0.05, 0)
		n.basis = Basis.looking_at(-t.way * t.dir, Vector3.UP)
