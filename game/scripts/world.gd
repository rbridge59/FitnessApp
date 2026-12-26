class_name World
extends Node3D
## Loads the generated land and everything on it, and sets the light, sky and sea.

signal progress(part: float, what: String)

enum Quality { LOW, MEDIUM, HIGH, ULTRA }
const WEATHER := {
	"Sunny": {sun = Color(1, 0.945, 0.86), power = 3.0, up = 36.0, turn = 38.0, zenith = Color("2c62ad"), horizon = Color("a9c8dd"), cover = 0.45, cloud = 1.0, haze = 0.00011, ambient = 0.95, swell = 0.32},
	"Golden hour": {sun = Color(1, 0.74, 0.46), power = 3.6, up = 13.0, turn = 72.0, zenith = Color("3f74b5"), horizon = Color("ffd2a0"), cover = 0.44, cloud = 1.1, haze = 0.00014, ambient = 0.95, swell = 0.28},
	"Cloudy": {sun = Color(0.92, 0.95, 1), power = 0.8, up = 48.0, turn = 30.0, zenith = Color("7f93a8"), horizon = Color("c3ccd3"), cover = 0.68, cloud = 0.78, haze = 0.00028, ambient = 1.1, swell = 0.55},
	"Sea mist": {sun = Color(1, 0.96, 0.9), power = 1.1, up = 30.0, turn = 35.0, zenith = Color("9fb2c2"), horizon = Color("d3dadd"), cover = 0.55, cloud = 0.9, haze = 0.0024, ambient = 1.0, swell = 0.18}}

var sun: DirectionalLight3D
var env: Environment
var ocean: MeshInstance3D
var here := "" ## "coast" or "thames"
var _places_built := {} ## name -> the Node3D that holds it
var _into: Node3D ## where new pieces go while building
var quality := Quality.HIGH
var weather := "Sunny"
var _sky: ShaderMaterial
var _map := {}
var _sails: Node3D
var _grass: Array[MultiMeshInstance3D] = []
var _gulls: MultiMeshInstance3D
var _gull_paths: Array[Vector4] = []
var _boats: Array[MultiMeshInstance3D] = []
var _trees: Array[Dictionary] = []
var _time := 0.0


func build() -> void:
	_light()
	# Before any models exist, so the graphics card prepares its shaders once and not twice.
	set_quality(quality)


## Go to "coast" or "thames", building it the first time.
func visit(place: String) -> void:
	if place == here: return
	here = place
	for k: String in _places_built: _places_built[k].visible = k == place
	if not _places_built.has(place):
		_into = London.new() if place == "thames" else Node3D.new()
		_places_built[place] = _into
		add_child(_into)
		if place == "thames": await _build_thames()
		else: await _build_coast()
		_set_detail()
	set_quality(quality)
	set_weather(weather)
	await _say(1.0, "Ready")


func _build_thames() -> void:
	await _say(0.1, "Building London")
	(_into as London).build()
	await _say(0.7, "Planting the Embankment")
	_places(["london_moving.bin", "trees.bin"], "london_places")


func _build_coast() -> void:
	await _say(0.05, "Shaping the coast")
	_maps()
	_land()
	await _say(0.35, "Filling the sea")
	_sea()
	await _say(0.45, "Building the village")
	_places(["buildings.bin", "trees.bin"], "places")
	await _say(0.85, "Growing the grass. The first start takes longer.")
	_grow_grass()
	_make_gulls()


func _say(part: float, what: String) -> void:
	progress.emit(part, what)
	await get_tree().process_frame


func _light() -> void:
	sun = DirectionalLight3D.new()
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_split_1 = 0.05
	sun.directional_shadow_split_2 = 0.14
	sun.directional_shadow_split_3 = 0.38
	sun.directional_shadow_blend_splits = true
	sun.shadow_bias = 0.04
	sun.shadow_normal_bias = 1.2
	sun.light_angular_distance = 0.5
	add_child(sun)
	env = Environment.new()
	_sky = Mats.shader("sky", {noise_t = Pack.texture("noise.png")})
	env.sky = Sky.new()
	env.sky.sky_material = _sky
	env.sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL
	env.sky.radiance_size = Sky.RADIANCE_SIZE_256
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.12
	env.ssao_radius = 1.4
	env.ssao_intensity = 1.8
	env.fog_enabled = true
	env.fog_aerial_perspective = 0.65
	env.fog_sun_scatter = 0.12
	env.fog_sky_affect = 0.0
	env.glow_enabled = true
	env.glow_intensity = 0.35
	env.glow_bloom = 0.02
	env.glow_hdr_threshold = 1.3
	env.adjustment_enabled = true
	env.adjustment_saturation = 1.14
	env.adjustment_contrast = 1.05
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)


func set_weather(which: String) -> void:
	weather = which
	var w: Dictionary = WEATHER[which]
	sun.rotation_degrees = Vector3(-w.up, w.turn - 90.0 + 25.0, 0)
	sun.light_color = w.sun
	sun.light_energy = w.power
	_sky.set_shader_parameter("zenith", w.zenith)
	_sky.set_shader_parameter("horizon", w.horizon)
	_sky.set_shader_parameter("sun_tint", w.sun)
	_sky.set_shader_parameter("cover", w.cover)
	_sky.set_shader_parameter("cloud_light", w.cloud)
	env.ambient_light_energy = w.ambient
	env.fog_light_color = w.horizon
	env.fog_density = w.haze
	if ocean: ocean.material_override.set_shader_parameter("swell", w.swell)
	if _places_built.has("thames") and _places_built.thames.water: _places_built.thames.water.material_override.set_shader_parameter("swell", w.swell)


## Everything that costs graphics power, in one place.
func set_quality(q: Quality) -> void:
	quality = q
	var vp := get_viewport()
	RenderingServer.directional_shadow_atlas_set_size([1024, 2048, 4096, 8192][q], true)
	sun.directional_shadow_max_distance = [60, 110, 190, 320][q]
	vp.msaa_3d = [Viewport.MSAA_DISABLED, Viewport.MSAA_2X, Viewport.MSAA_2X, Viewport.MSAA_4X][q]
	vp.use_taa = false
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if q < Quality.ULTRA else Viewport.SCREEN_SPACE_AA_SMAA
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR
	vp.scaling_3d_scale = [0.67, 0.85, 1.0, 1.0][q]
	env.ssao_enabled = q >= Quality.MEDIUM
	env.ssil_enabled = q == Quality.ULTRA
	env.ssr_enabled = q == Quality.ULTRA or (q == Quality.HIGH and here == "thames") # the river mirrors the banks
	_set_detail()


func _set_detail() -> void:
	var q := quality
	for i in _grass.size(): _grass[i].multimesh.visible_instance_count = int(_grass[i].multimesh.instance_count * [0.12, 0.4, 0.75, 1.0][q])
	var far: float = [0.45, 0.75, 1.0, 1.7][q]
	for t in _trees:
		t.node.visibility_range_begin = t.begin * far
		t.node.visibility_range_end = t.end * (far if t.end < 1000.0 else [0.45, 0.7, 1.0, 1.0][q])
		t.node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if t.lod == 0 or (t.lod == 1 and q >= Quality.HIGH) else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _maps() -> void:
	var t := Pack.json("terrain.json")
	var h := Image.create_from_data(int(t.w), int(t.h), false, Image.FORMAT_RF, FileAccess.get_file_as_bytes("res://gen/height.raw"))
	_map = {height_map = ImageTexture.create_from_image(h), colour_map = Pack.texture("ground_colour.png"), mask_map = Pack.texture("ground_mask.png"),
		map_area = Vector4(t.x0, t.y0, t.w * t.cell, t.h * t.cell), noise_t = Pack.texture("noise.png")}


func _mesh(mesh: Mesh, mat: Material, shadows := true) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.material_override = mat
	if not shadows: m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_into.add_child(m)
	return m


func _land() -> void:
	var tex := {}
	for n: String in ["grass", "sand", "shingle", "chalk", "soil"]: tex[n + "_t"] = Pack.texture(n + ".png")
	for n: String in ["grass", "shingle", "chalk"]: tex[n + "_n"] = Pack.texture(n + "_n.png")
	tex.merge(_map)
	var ground := Mats.shader("terrain", tex)
	for m in Pack.meshes("terrain.bin"): _mesh(m.mesh, ground)
	for m in Pack.meshes("far.bin"): _mesh(m.mesh, Mats.get_mat("far"), false)
	for m in Pack.meshes("road.bin"): _mesh(m.mesh, Mats.get_mat(m.material))


## A disc of water rings, fine near the camera and coarse at the horizon, that travels with it.
func _sea() -> void:
	var v := PackedVector3Array()
	var idx := PackedInt32Array()
	var spokes := 160
	var rings := 130
	for r in rings:
		var rad := 0.5 * pow(24000.0 / 0.5, float(r) / (rings - 1))
		for s in spokes: v.append(Vector3(cos(s * TAU / spokes), 0, sin(s * TAU / spokes)) * rad)
	for r in rings - 1:
		for s in spokes:
			var a := r * spokes + s
			var b := r * spokes + (s + 1) % spokes
			idx.append_array([a, b, a + spokes, b, b + spokes, a + spokes])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var p := _map.duplicate()
	p.waves_n = Pack.texture("waves_n.png")
	p.foam_t = Pack.texture("foam.png")
	ocean = _mesh(mesh, Mats.shader("ocean", p), false)
	ocean.extra_cull_margin = 16000


func _places(files: Array, list: String) -> void:
	var models := {}
	for file: String in files:
		for m in Pack.meshes(file):
			if not models.has(m.name): models[m.name] = []
			models[m.name].append(m)
	var head := Pack.json(list + ".json")
	var raw := FileAccess.get_file_as_bytes("res://gen/%s.raw" % list).to_float32_array()
	for kind: String in head:
		var at := int(head[kind][0])
		var tree: bool = models[kind][0].has("lod")
		var cell := 64.0 if tree else 160.0
		var cells := {}
		for i in int(head[kind][1]):
			var o := at + i * 6
			var key := Vector2i(int(floor(raw[o] / cell)), int(floor(raw[o + 2] / cell)))
			if not cells.has(key): cells[key] = PackedInt32Array()
			cells[key].append(o)
		for key: Vector2i in cells:
			var rows: PackedInt32Array = cells[key]
			var mid := Vector3((key.x + 0.5) * cell, raw[rows[0] + 1], (key.y + 0.5) * cell)
			for m: Dictionary in models[kind]:
				var mm := MultiMesh.new()
				mm.transform_format = MultiMesh.TRANSFORM_3D
				mm.use_custom_data = true
				mm.mesh = m.mesh
				mm.instance_count = rows.size()
				for i in rows.size():
					var o := rows[i]
					var b := Basis(Vector3.UP, raw[o + 3]).scaled(Vector3.ONE * raw[o + 4])
					mm.set_instance_transform(i, Transform3D(b, Vector3(raw[o], raw[o + 1], raw[o + 2]) - mid))
					mm.set_instance_custom_data(i, Color(raw[o + 5], fposmod(raw[o + 5] * 7.3, 1.0), 0, 0))
				var n := MultiMeshInstance3D.new()
				n.multimesh = mm
				n.material_override = Mats.get_mat(m.material)
				n.position = mid
				_into.add_child(n)
				if tree:
					var small: bool = kind in ["hedge", "gorse"]
					var ends: Array = [45.0, 150.0, 900.0] if small else [70.0, 230.0, 3200.0]
					var lod := int(m.lod)
					_trees.append({node = n, lod = lod, begin = 0.0 if lod == 0 else ends[lod - 1], end = ends[lod]})
				elif kind in ["fence", "marker", "bench", "lamp", "river_lamp", "gravestone", "sheep_grazing", "sheep_standing"]: n.visibility_range_end = 700.0 if kind != "river_lamp" else 1100.0
				if kind.begins_with("boat"): _boats.append(n)
				if kind == "windmill_sails":
					_sails = n
					n.position = Vector3(raw[at], raw[at + 1], raw[at + 2])
					mm.set_instance_transform(0, Transform3D())
					n.set_meta("turn", raw[at + 3])


func _grow_grass() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	# patch size, tufts, blades per tuft, size, hidden nearer than
	for layer: Array in [[52.0, 42000, 9, 1.0, 0.0], [170.0, 46000, 6, 1.75, 17.0]]:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = _tuft(rng, layer[2], layer[3])
		mm.instance_count = layer[1]
		for i: int in layer[1]:
			mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, rng.randf() * TAU), Vector3(rng.randf() * layer[0], 0, rng.randf() * layer[0])))
			mm.set_instance_custom_data(i, Color(rng.randf(), rng.randf(), 0, 0))
		var n := MultiMeshInstance3D.new()
		n.multimesh = mm
		var p := _map.duplicate()
		p.patch_size = layer[0]
		p.near_fade = layer[4]
		p.blade = 1.0 if layer[4] == 0.0 else 1.15
		n.material_override = Mats.shader("grass", p)
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		n.custom_aabb = AABB(Vector3(-20000, -200, -20000), Vector3(40000, 600, 40000))
		_into.add_child(n)
		_grass.append(n)


func _tuft(rng: RandomNumberGenerator, blades: int, size: float) -> ArrayMesh:
	var v := PackedVector3Array()
	var idx := PackedInt32Array()
	for b in blades:
		var a := rng.randf() * TAU
		var at := Vector3(cos(a), 0, sin(a)) * rng.randf_range(0.0, 0.16) * size
		var lean := Vector3(cos(a + rng.randf_range(-1, 1)), 0, sin(a)) * rng.randf_range(0.05, 0.28) * size
		var side := Vector3(-sin(a), 0, cos(a)) * 0.011 * size
		var h := rng.randf_range(0.55, 1.0)
		var k := v.size()
		v.append_array([at - side, at + side, at + lean * 0.35 - side * 0.8 + Vector3(0, h * 0.55, 0), at + lean * 0.35 + side * 0.8 + Vector3(0, h * 0.55, 0), at + lean + Vector3(0, h, 0)])
		idx.append_array([k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m


func _make_gulls() -> void:
	var mesh: Mesh
	for m in Pack.meshes("buildings.bin"): if m.name == "gull": mesh = m.mesh
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = 60
	var rng := RandomNumberGenerator.new()
	rng.seed = 3
	for i in 60:
		mm.set_instance_custom_data(i, Color(rng.randf(), 0, 0, 0))
		var x := rng.randf_range(-250, 3300)
		_gull_paths.append(Vector4(x, rng.randf_range(9, 26) + (55.0 if x > 1500 else 0.0), rng.randf_range(20, 230) + (130.0 if x > 1500 else 0.0), rng.randf_range(12, 38)))
	_gulls = MultiMeshInstance3D.new()
	_gulls.multimesh = mm
	_gulls.material_override = Mats.get_mat("gull")
	_gulls.custom_aabb = AABB(Vector3(-400, 0, -200), Vector3(4200, 150, 900))
	_into.add_child(_gulls)


func _process(dt: float) -> void:
	_time += dt
	if here != "coast": return
	if _gulls:
		for i in _gull_paths.size():
			var g := _gull_paths[i]
			var way := 1.0 if i % 2 else -1.0
			var a := _time * 9.0 / g.w * way + i
			var p := Vector3(g.x + cos(a) * g.w * 1.5, g.y + sin(a * 1.7) * 2.5, g.z + sin(a) * g.w)
			var f := Vector3(-sin(a) * 1.5, 0, cos(a)) * way
			_gulls.multimesh.set_instance_transform(i, Transform3D(Basis.looking_at(f, Vector3.UP).rotated(f.normalized(), 0.35 * way) * Basis().scaled(Vector3.ONE * 1.1), p))
	if _sails: _sails.basis = Basis(Vector3.UP, _sails.get_meta("turn")) * Basis(Vector3.BACK, _time * 0.7)
	for i in _boats.size(): _boats[i].position.y += cos(_time * 1.1 + i) * 0.045 * dt
	var cam := get_viewport().get_camera_3d()
	if ocean and cam: ocean.position = Vector3(snappedf(cam.global_position.x, 0.5), 0, snappedf(cam.global_position.z, 0.5))
