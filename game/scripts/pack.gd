class_name Pack
## Loads the generated .bin mesh files and image files made by game/tools.

static func meshes(path: String) -> Array[Dictionary]:
	var f := FileAccess.open("res://gen/" + path, FileAccess.READ)
	assert(f, "Missing res://gen/%s. Run game/build.sh first." % path)
	var n := f.get_32()
	var head: Dictionary = JSON.parse_string(f.get_buffer(n).get_string_from_utf8())
	var base := 4 + n
	var out: Array[Dictionary] = []
	for m: Dictionary in head.meshes:
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		for key: String in m.arrays:
			var at: Array = m.arrays[key]
			f.seek(base + int(at[0]))
			var b := f.get_buffer(int(at[1]) * 4)
			match key:
				"pos": a[Mesh.ARRAY_VERTEX] = b.to_vector3_array()
				"nrm": a[Mesh.ARRAY_NORMAL] = b.to_vector3_array()
				"uv": a[Mesh.ARRAY_TEX_UV] = b.to_vector2_array()
				"uv2": a[Mesh.ARRAY_TEX_UV2] = b.to_vector2_array()
				"col": a[Mesh.ARRAY_COLOR] = b.to_color_array()
				"idx": a[Mesh.ARRAY_INDEX] = b.to_int32_array()
				"bones": a[Mesh.ARRAY_BONES] = b.to_int32_array()
				"weights": a[Mesh.ARRAY_WEIGHTS] = b.to_float32_array()
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
		m.mesh = mesh
		out.append(m)
	return out


static func json(path: String) -> Dictionary:
	return JSON.parse_string(FileAccess.get_file_as_string("res://gen/" + path))


static var _images := {}

## A picture saved as <name>.png.bin or <name>.jpg.bin (renamed so the editor leaves it alone).
static func texture(name: String, mipmaps := true) -> ImageTexture:
	if not _images.has(name):
		var b := FileAccess.get_file_as_bytes("res://gen/%s.bin" % name)
		var im := Image.new()
		if name.ends_with(".jpg"): im.load_jpg_from_buffer(b)
		else: im.load_png_from_buffer(b)
		if mipmaps: im.generate_mipmaps(name.contains("_n."))
		_images[name] = ImageTexture.create_from_image(im)
	return _images[name]
