class_name Rider
extends Node3D
## A rider on a road bike. Call `animate` every frame with how far the bike moved and the cadence.

static var _parts: Array[Dictionary] = []
static var _info: Dictionary

var crank := 0.0
var wheel := 0.0
var _skel: Skeleton3D
var _spin := {}
var _pedals: Array[Node3D] = []
var _upper: Node3D
var _sway := 0.0


static func _v(a: Array) -> Vector3: return Vector3(a[0], a[1], a[2])


func _init(jersey := Color("1464d2"), accent := Color("0b1a3a"), frame := Color("e8501e"), helmet := Color("f4f6f8")) -> void:
	if _parts.is_empty():
		_parts = Pack.meshes("rider.bin")
		_info = Pack.json("rider.json")
	_upper = Node3D.new()
	add_child(_upper)
	_skel = Skeleton3D.new()
	_upper.add_child(_skel)
	var skin := Skin.new()
	for b: String in _info.bones:
		var i := _skel.add_bone(b)
		var rest := Transform3D.IDENTITY
		if b != "body":
			var leg: Dictionary = _info.legs[b.right(1)]
			rest.origin = _v(leg[{"thigh": "hip", "shin": "knee", "foot": "ankle"}[b.get_slice(".", 0)]])
		_skel.set_bone_rest(i, rest)
		_skel.set_bone_pose(i, rest)
		skin.add_bind(i, rest.affine_inverse())
	var tints := {
		"jersey": Mats.shader("kit", {mask = Pack.texture("jersey.png"), main_colour = jersey, second_colour = accent}),
		"bib": Mats.shader("kit", {main_colour = Color(0.025, 0.027, 0.035), use_mask = 0.0, weave = 0.01}),
		"sock": Mats.shader("kit", {main_colour = Color(0.9, 0.9, 0.9), use_mask = 0.0, weave = 0.0}),
		"shoe": Mats.plain(Color(0.88, 0.89, 0.9), 0.35), "helmet": Mats.plain(helmet, 0.22), "frame": Mats.plain(frame, 0.25, 0.25)}
	for k: String in ["helmet", "frame"]:
		tints[k].clearcoat_enabled = true
		tints[k].clearcoat_roughness = 0.08
	for p in _parts:
		var mi := MeshInstance3D.new()
		mi.mesh = p.mesh
		mi.material_override = tints.get(p.material, null) if tints.has(p.material) else Mats.get_mat(p.material)
		mi.gi_mode = GeometryInstance3D.GI_MODE_DYNAMIC
		if p.get("skinned", false):
			mi.skin = skin
			_skel.add_child(mi)
			mi.skeleton = NodePath("..")
		elif p.has("pivot"):
			if not _spin.has(p.name):
				_spin[p.name] = Node3D.new()
				_spin[p.name].position = _v(p.pivot)
				add_child(_spin[p.name])
			_spin[p.name].add_child(mi)
		elif p.name.begins_with("pedal"):
			add_child(mi)
			_pedals.append(mi)
		elif p.name in ["helmet", "glasses", "straps"]: _upper.add_child(mi)
		else: add_child(mi)
	animate(0, 0, 0, 0)


## distance in metres since last frame; lean in radians, positive to the right; effort 0..1 rocks the shoulders.
func animate(dt: float, distance: float, cadence: float, lean: float, effort := 0.3) -> void:
	wheel = fposmod(wheel + distance / float(_info.wheel_radius), TAU)
	crank = fposmod(crank + cadence / 60.0 * TAU * dt, TAU)
	rotation.z = -lean
	# Wheels and cranks turn forwards: the top moves towards -z.
	_spin.wheel_r.rotation.x = -wheel
	_spin.wheel_f.rotation.x = -wheel
	_spin.crank.rotation.x = -crank
	_sway = sin(crank) * (0.006 + 0.02 * effort)
	_upper.rotation.z = _sway
	_upper.position.y = absf(cos(crank)) * 0.004 * effort
	var bb := _v(_info.bb)
	for i in 2:
		var side: String = ["R", "L"][i]
		var s := 1.0 if i == 0 else -1.0
		var a := crank + (0.0 if i == 0 else PI)
		var pedal := bb + Vector3(s * float(_info.pedal_x), -sin(a) * float(_info.crank), -cos(a) * float(_info.crank))
		_pedals[i].position = pedal
		_leg(side, pedal, a)


func _leg(side: String, pedal: Vector3, a: float) -> void:
	var leg: Dictionary = _info.legs[side]
	var hip0 := _v(leg.hip)
	var knee0 := _v(leg.knee)
	var ankle0 := _v(leg.ankle)
	# The heel drops a little on the way down and lifts at the back of the stroke.
	var tilt := deg_to_rad(-6.0 + 13.0 * sin(a - 0.5) * -1.0)
	var foot := Basis(Vector3.RIGHT, tilt)
	var pedal0 := _v(_info.bb) + Vector3(signf(ankle0.x) * float(_info.pedal_x), 0, -float(_info.crank))
	var ankle := _upper.transform.affine_inverse() * (pedal + foot * (ankle0 - pedal0))
	var l1 := float(leg.thigh)
	var l2 := float(leg.shin)
	var d := ankle - hip0
	var len := minf(d.length(), (l1 + l2) * 0.999)
	d = d.normalized()
	var x := (l1 * l1 - l2 * l2 + len * len) / (2.0 * len)
	var bend := Vector3(signf(ankle0.x) * 0.05, 0, -1)
	bend = (bend - d * bend.dot(d)).normalized()
	var knee := hip0 + d * x + bend * sqrt(maxf(0.0, l1 * l1 - x * x))
	_place("thigh." + side, hip0, Basis(Quaternion((knee0 - hip0).normalized(), (knee - hip0).normalized())))
	_place("shin." + side, knee, Basis(Quaternion((ankle0 - knee0).normalized(), (ankle - knee).normalized())))
	_place("foot." + side, ankle, foot)


func _place(bone: String, at: Vector3, turn: Basis) -> void:
	_skel.set_bone_pose(_skel.find_bone(bone), Transform3D(turn, at))
