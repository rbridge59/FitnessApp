class_name Rower
extends Athlete
## A sculler in a racing boat. The boat travels towards -z like everything else, so the rower looks back along +z.
## Inside `_turned` things are as the boat was drawn: the rower faces -z (the stern) and the water is at y = 0.
## The stroke and measurements are shared with the web app: src/ui/world/ultra/people.ts, strokeAt and BOAT.

const DRIVE := 0.4 ## the share of a stroke with the blades in the water
const HANDS := 0.06 ## how far in from the end of the oar the hands sit

static var _boat: Array[Dictionary] = []
static var _size: Dictionary

var phase := 0.0 ## 0..1; the blades go in at 0
var _turned := Node3D.new()
var _seat := Node3D.new()
var _oars := {}
var _wash: ShaderMaterial


func _init(shirt := Color("1464d2"), accent := Color("0b1a3a"), cap := Color("f4f6f8"), hull := Color("f4f5f6")) -> void:
	super(shirt, accent, cap)
	if _boat.is_empty():
		_boat = Pack.meshes("scull.bin")
		_size = Pack.json("scull.json")
	remove_child(_skel)
	_turned.rotation.y = PI
	add_child(_turned)
	_turned.add_child(_skel)
	_turned.add_child(_seat)
	for s: String in ["L", "R"]:
		_oars[s] = Node3D.new()
		_turned.add_child(_oars[s])
	var looks := {}
	for k: String in _size.looks: looks[k] = _look(_size.looks[k], {"hull": hull, "trim": shirt, "blade": shirt}.get(k))
	for p in _boat:
		var mi := MeshInstance3D.new()
		mi.mesh = p.mesh
		mi.material_override = looks[p.material.trim_prefix("scull_")]
		var to: Node3D = {"seat": _seat, "oar.L": _oars.L, "oar.R": _oars.R}.get(p.name, _turned)
		to.add_child(mi)
	var wake := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(9, 34)
	plane.center_offset = Vector3(0, 0.012, 12)
	wake.mesh = plane
	_wash = Mats.shader("wake", {noise_t = Pack.texture("noise.png")})
	wake.material_override = _wash
	add_child(wake)
	_pose_at(0.0)


static func _look(l: Array, tint: Variant) -> StandardMaterial3D:
	var m := Mats.plain(tint if tint else Color.hex((int(l[0]) << 8) | 0xFF), l[1], l[2])
	m.vertex_color_use_as_albedo = false
	if l[3]: m.cull_mode = BaseMaterial3D.CULL_DISABLED
	if tint or l[1] < 0.4: m.clearcoat_enabled = true
	return m


## rate: strokes a minute; speed in m/s, for the wake.
func animate(dt: float, rate: float, speed: float) -> void:
	phase = fposmod(phase + rate / 60.0 * dt, 1.0)
	_wash.set_shader_parameter("speed", speed)
	_wash.set_shader_parameter("stroke", phase)
	_pose_at(phase)


## For the rower's own view: leaves the boat and oars.
func hide_rower(on: bool) -> void: _skel.visible = not on


static func _ease(a: float, b: float, x: float) -> float: return smoothstep(a, b, x)


## Driving: legs, then back, then arms. Coming back: arms, then body, then up the slide.
## lift: 0 blade buried, 1 clear of the water. feather: 0 blade upright, 1 lying flat.
static func stroke(t: float) -> Dictionary:
	if t < DRIVE:
		var d := t / DRIVE
		return {legs = _ease(0, 0.72, d), back = _ease(0.28, 0.9, d), arms = _ease(0.58, 1, d), lift = 1.0 - _ease(-0.06, 0.05, d) + _ease(0.965, 1.0, d) * 0.45, feather = 0.0}
	var r := (t - DRIVE) / (1.0 - DRIVE)
	return {legs = 1.0 - _ease(0.34, 1, r), back = 1.0 - _ease(0.10, 0.46, r), arms = 1.0 - _ease(0, 0.26, r),
		lift = maxf(0.0, 0.45 + 0.55 * _ease(0, 0.10, r) - _ease(0.95, 1, r) * 0.55), feather = _ease(0.0, 0.10, r) * (1.0 - _ease(0.78, 0.93, r))}


func _pose_at(t: float) -> void:
	var k := stroke(t)
	# The boat dips a touch as the weight comes forward.
	_turned.position.y = -0.012 * (1.0 - k.legs) + sin(t * TAU) * 0.005
	_turned.rotation.x = (k.legs - 0.5) * 0.006
	var lean: float = 0.46 - 0.86 * k.back
	var hips := Vector3(0, _size.hipHeight, lerpf(_size.seatCatch, _size.seatFinish, k.legs))
	_seat.position.z = hips.z + 0.01
	spine(hips, [lean * 0.62, lean * 0.9 + 0.08, lean + 0.14, lean * 0.45 + 0.08, 0.04])
	var shoulder := follow("chest", "upperarm.R")
	var handle_z := lerpf(shoulder.z - 0.565, shoulder.z - 0.10, k.arms)
	var swing := asin(clampf((handle_z - _size.lock[2]) / _size.inboard, -0.94, 0.94))
	var dip := asin((-0.05 + 0.25 * k.lift - _size.lock[1]) / _size.outboard)
	for side: String in ["R", "L"]:
		var x := 1.0 if side == "R" else -1.0
		var lock := Vector3(_size.lock[0] * x, _size.lock[1], _size.lock[2])
		var along := Vector3(x * cos(swing) * cos(dip), sin(dip), -sin(swing) * cos(dip)) # from the lock to the blade
		var zz := along.cross(Vector3.UP).normalized()
		var turn: float = (k.feather * PI / 2 * 0.96 + 0.05) * -x
		_oars[side].transform = Transform3D(Basis(along, zz.cross(along).normalized(), zz) * Basis(Vector3.RIGHT, turn), lock)
		var handle: Vector3 = lock - along * (_size.inboard - HANDS) + Vector3(0, -0.012 * x, 0) # left hand over right
		var wrist: Vector3 = handle + Vector3(0.012 * x, 0.036 + 0.03 * k.feather, 0.088)
		limb("upperarm." + side, "forearm." + side, "hand." + side, follow("chest", "upperarm." + side), wrist, Vector3(0.62 * x, -0.55 - 0.2 * k.arms, 0.55 * k.arms + 0.05))
		hand(side, Vector3(-0.04 * x, -0.12 - 0.25 * k.feather, -1), Vector3(-x, 0.12, 0.02))
		var ankle := Vector3(_size.ankle[0] * x, _size.ankle[1], _size.ankle[2] + 0.03 * k.legs)
		place("foot." + side, Basis(Vector3.RIGHT, 0.80 - 0.11 * (1.0 - k.legs)), ankle) # heels rise at the catch
		limb("thigh." + side, "shin." + side, "foot." + side, follow("pelvis", "thigh." + side), ankle, Vector3(0.16 * x, 1, -0.15))
