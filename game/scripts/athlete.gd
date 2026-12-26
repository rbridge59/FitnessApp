class_name Athlete
extends Node3D
## A person whose whole body can be posed, joint by joint. Runner and Rower move it. Faces -z, feet at y = 0.

static var _parts: Array[Dictionary] = []
static var _info: Dictionary

var joints := {} ## where each joint is when standing
var _skel := Skeleton3D.new()
var _pose := {} ## bone -> Transform3D that carries its standing position to its new one


func _init(shirt: Color, accent: Color, cap: Color) -> void:
	if _parts.is_empty():
		_parts = Pack.meshes("athlete.bin")
		_info = Pack.json("athlete.json")
	for k: String in _info.joints: joints[k] = Vector3(_info.joints[k][0], _info.joints[k][1], _info.joints[k][2])
	add_child(_skel)
	var skin := Skin.new()
	for b: String in _info.bones:
		var i := _skel.add_bone(b)
		var rest := Transform3D(Basis.IDENTITY, joints[b])
		_skel.set_bone_rest(i, rest)
		skin.add_bind(i, rest.affine_inverse())
		_pose[b] = Transform3D.IDENTITY
	var tints := {
		"jersey": Mats.shader("kit", {mask = Pack.texture("jersey.png"), main_colour = shirt, second_colour = accent}),
		"bib": Mats.shader("kit", {main_colour = Color(0.03, 0.032, 0.042), use_mask = 0.0, weave = 0.01}),
		"sock": Mats.shader("kit", {main_colour = Color(0.9, 0.9, 0.9), use_mask = 0.0, weave = 0.0}),
		"shoe": Mats.plain(accent.lerp(Color(0.92, 0.95, 0.3), 0.55), 0.5), "sole": Mats.plain(Color(0.93, 0.93, 0.92), 0.7), "cap": Mats.plain(cap, 0.8)}
	for p in _parts:
		var mi := MeshInstance3D.new()
		mi.mesh = p.mesh
		mi.material_override = tints[p.material] if tints.has(p.material) else Mats.get_mat(p.material)
		mi.gi_mode = GeometryInstance3D.GI_MODE_DYNAMIC
		if p.get("skinned", false):
			mi.skin = skin
			_skel.add_child(mi)
			mi.skeleton = NodePath("..")
		else:
			var hold := BoneAttachment3D.new() # cap and glasses
			hold.bone_name = "head"
			_skel.add_child(hold)
			hold.add_child(mi)
			mi.position = -joints.head


## Where a joint ends up once `bone` has been placed.
func follow(bone: String, joint: String) -> Vector3: return _pose[bone] * joints[joint]


func place(bone: String, turn: Basis, to: Vector3) -> void:
	_pose[bone] = Transform3D(turn, to - turn * joints[bone])
	_skel.set_bone_pose(_skel.find_bone(bone), Transform3D(turn, to))


## Pelvis, back, neck and head, each tipped forward by its own angle; `twist` turns the shoulders.
func spine(hips: Vector3, tips: Array, twist := 0.0, hip_twist := 0.0) -> void:
	var at := hips
	var names := ["pelvis", "spine", "chest", "neck", "head"]
	var turns := [hip_twist, (twist + hip_twist) * 0.5, twist, twist * 0.3, 0.0]
	for i in 5:
		place(names[i], Basis(Vector3.UP, turns[i]) * Basis(Vector3.RIGHT, -float(tips[i])), at)
		if i < 4: at = follow(names[i], names[i + 1])


## Bends an arm or leg to reach from its socket to `end`, with the middle joint pushed towards `pole`.
func limb(upper: String, lower: String, tip: String, start: Vector3, end: Vector3, pole: Vector3) -> void:
	var a: Vector3 = joints[upper]
	var b: Vector3 = joints[lower]
	var c: Vector3 = joints[tip]
	var l1 := a.distance_to(b)
	var l2 := b.distance_to(c)
	var way := (end - start).normalized()
	var d := minf(start.distance_to(end), (l1 + l2) * 0.998)
	var x := (l1 * l1 - l2 * l2 + d * d) / (2.0 * d)
	var out := (pole - way * pole.dot(way)).normalized()
	var mid := start + way * x + out * sqrt(maxf(0.0, l1 * l1 - x * x))
	# Knees face forwards at rest, elbows backwards.
	var rest := Vector3(0, 0, -1) if upper.begins_with("thigh") else Vector3(0, 0, 1)
	place(upper, _aim(b - a, rest, mid - start, out), start)
	place(lower, _aim(c - b, rest, start + way * d - mid, out), mid)


## Points a hand along `way`, with its index-finger side towards `up`.
func hand(side: String, way: Vector3, up: Vector3) -> void:
	var w := "hand." + side
	place(w, _aim(joints["knuckle." + side] - joints[w], joints["index." + side] - joints["little." + side], way, up), follow("forearm." + side, w))


static func _frame(way: Vector3, pole: Vector3) -> Basis:
	var x := way.normalized()
	var y := x.cross(pole).normalized()
	return Basis(x, y, x.cross(y))


static func _aim(rest_way: Vector3, rest_pole: Vector3, way: Vector3, pole: Vector3) -> Basis:
	return _frame(way, pole) * _frame(rest_way, rest_pole).transposed()
