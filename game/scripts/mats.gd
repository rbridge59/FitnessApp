class_name Mats
## Every surface used by the generated models, by name.

static var _cache := {}

static func plain(colour: Color, rough := 0.6, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = colour
	m.roughness = rough
	m.metallic = metal
	m.vertex_color_use_as_albedo = true
	m.vertex_color_is_srgb = true
	return m


static func get_mat(name: String) -> Material:
	if not _cache.has(name): _cache[name] = _make(name)
	return _cache[name]


static func shader(path: String, params := {}) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/%s.gdshader" % path)
	for k: String in params: m.set_shader_parameter(k, params[k])
	return m


static func _make(name: String) -> Material:
	if name.begins_with("london_"): return _london(name.trim_prefix("london_"))
	match name:
		"rubber": return plain(Color(0.03, 0.03, 0.032), 0.85)
		"tape": return plain(Color(0.035, 0.035, 0.04), 0.8)
		"saddle": return plain(Color(0.03, 0.03, 0.033), 0.55)
		"black_plastic": return plain(Color(0.03, 0.03, 0.035), 0.45)
		"black_metal": return plain(Color(0.06, 0.06, 0.065), 0.35, 0.8)
		"steel": return plain(Color(0.62, 0.63, 0.65), 0.28, 1.0)
		"carbon":
			var m := plain(Color(0.028, 0.029, 0.032), 0.3)
			m.clearcoat_enabled = true
			m.clearcoat_roughness = 0.12
			return m
		"bottle": return plain(Color(0.82, 0.86, 0.9), 0.4)
		"glove": return plain(Color(0.05, 0.05, 0.06), 0.8)
		"lens":
			var m := plain(Color(0.02, 0.025, 0.05), 0.06, 0.6)
			m.clearcoat_enabled = true
			return m
		"screen":
			var m := plain(Color(0.55, 0.65, 0.6), 0.2)
			m.emission_enabled = true
			m.emission = Color(0.35, 0.45, 0.42)
			return m
		"rear_light":
			var m := plain(Color(0.7, 0.02, 0.02), 0.3)
			m.emission_enabled = true
			m.emission = Color(1, 0.05, 0.03)
			m.emission_energy_multiplier = 2.5
			return m
		"skin":
			var m := plain(Color(1, 0.96, 0.93), 0.52)
			m.albedo_texture = Pack.texture("skin.jpg")
			m.subsurf_scatter_enabled = true
			m.subsurf_scatter_strength = 0.15
			return m
		"paint", "paint2": return plain(Color.WHITE, 0.55)
		"brass": return plain(Color(0.75, 0.58, 0.28), 0.3, 1.0)
		"rust": return plain(Color(0.20, 0.17, 0.15), 0.8, 0.3)
		"terracotta": return plain(Color(0.50, 0.24, 0.15), 0.85)
		"wool": return plain(Color.WHITE, 1.0)
		"awning":
			var m := plain(Color.WHITE, 0.8)
			var im := Image.create(16, 1, true, Image.FORMAT_RGB8)
			for x in 16: im.set_pixel(x, 0, Color.WHITE if x % 16 < 8 else Color(0.35, 0.55, 0.7))
			im.generate_mipmaps()
			m.albedo_texture = ImageTexture.create_from_image(im)
			m.uv1_scale = Vector3(1.6, 1, 1)
			return m
		"glass":
			var m := plain(Color(0.035, 0.045, 0.055), 0.06)
			m.metallic_specular = 0.9
			return m
		"lantern_glass":
			var m := plain(Color(0.7, 0.8, 0.85, 0.25), 0.05)
			m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			return m
		"lantern":
			var m := plain(Color(1, 0.95, 0.8), 0.3)
			m.emission_enabled = true
			m.emission = Color(1, 0.9, 0.65)
			m.emission_energy_multiplier = 3.0
			return m
		"banner":
			var m := plain(Color.WHITE, 0.6)
			m.albedo_texture = Pack.texture("banner.png")
			return m
		"render": return _tiled("render", 2.0, 0.8)
		"brick": return _tiled("brick", 1.1, 1.0)
		"flint": return _tiled("flint", 2.0, 1.0)
		"stone": return _tiled("render", 1.7, 1.2, Color(0.62, 0.59, 0.52))
		"tile": return _tiled("tile", 1.5, 1.0)
		"slate": return _tiled("slate", 3.0, 1.0)
		"wood", "wood2": return _tiled("wood", 1.6, 0.8)
		"boards": return _tiled("wood", 1.8, 1.0)
		"pavement": return _tiled("paving", 1.8, 1.0)
		"bark": return _tiled("bark", 1.0, 1.2)
		"shrub": return _tiled("grass", 0.18, 1.0, Color(0.32, 0.42, 0.15))
		"gull": return shader("gull")
		"leaves": return shader("leaves", {leaf_t = Pack.texture("leaves.png")})
		"gorse": return shader("leaves", {leaf_t = Pack.texture("leaves.png"), tint = Vector3(0.72, 0.85, 0.7), flowers = 0.6, wind = 0.4})
		"far": return shader("far", {noise_t = Pack.texture("noise.png")})
		"road": return shader("road", {asphalt_t = Pack.texture("asphalt.png"), asphalt_n = Pack.texture("asphalt_n.png"), noise_t = Pack.texture("noise.png")})
	push_warning("No material called " + name)
	return plain(Color.MAGENTA)


static func _london(name: String) -> Material:
	var noise := {noise_t = Pack.texture("noise.png")}
	match name:
		"city": return shader("london_city", noise)
		"trim", "roofing", "cloth":
			var m := plain(Color.WHITE, 0.65)
			if name == "cloth": m.cull_mode = BaseMaterial3D.CULL_DISABLED # boat hulls are a single skin
			return m
		"paint": return plain(Color.WHITE, 0.42, 0.1)
		"metal": return plain(Color.WHITE, 0.45, 0.5)
		"glass": return plain(Color.WHITE, 0.08, 0.4)
		"lamp":
			var m := plain(Color.WHITE, 0.4)
			m.emission_enabled = true
			m.emission = Color(1, 0.85, 0.63)
			m.emission_energy_multiplier = 0.6
			return m
	noise.kind = {street = 0, lawn = 1, granite = 2, concrete = 3, gothic = 4}.get(name, 5)
	return shader("london_kit", noise)


## A repeating texture that covers `metres` per repeat, tinted by vertex colour.
static func _tiled(name: String, metres: float, bump: float, tint := Color.WHITE) -> StandardMaterial3D:
	var m := plain(tint, 1.0)
	m.albedo_texture = Pack.texture(name + ".png")
	m.roughness_texture = Pack.texture(name + ".png")
	m.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_ALPHA
	m.normal_enabled = true
	m.normal_texture = Pack.texture(name + "_n.png")
	m.normal_scale = bump
	m.uv1_triplanar = name in ["render", "grass"]
	m.uv1_world_triplanar = false
	m.uv1_scale = Vector3.ONE / metres
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	m.metallic_specular = 0.3
	return m
