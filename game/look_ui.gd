extends SceneTree
## Dev only: pictures of the real game. -- <w>x<h> <action>:<file>...
func snap(file: String) -> void:
	RenderingServer.render_loop_enabled = true
	for i in 4: await process_frame
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(file)
	RenderingServer.render_loop_enabled = false
	print(file, " ", Time.get_ticks_msec())

func _initialize() -> void:
	await process_frame
	var a := OS.get_cmdline_user_args()
	var sz := a[0].split("x")
	root.size = Vector2i(int(sz[0]), int(sz[1]))
	RenderingServer.render_loop_enabled = false
	var m: Node = load("res://main.tscn").instantiate()
	m.settings.window = "Window"
	if "--low" in a: m.settings.quality = "Low"; m.settings.bots = 1.0
	root.add_child(m)
	while not m._ready_to_ride: await process_frame
	print("ready ", Time.get_ticks_msec())
	for k in range(1, a.size()):
		if a[k].begins_with("--"): continue
		var s := a[k].split(":")
		var p := s[0].split(",")
		match p[0]:
			"menu": m.menu.open("start"); m.menu._show(p[1])
			"search":
				m.devices.search(); await create_timer(1.5).timeout
				for id: String in m.devices.known: m.devices.connect_to(id)
				await create_timer(1.5).timeout; m.menu._show("devices")
			"sport": m.settings.sport = p[1]; m._apply("sport"); continue
			"finish": m.finish()
			"look": # look,x,y,z,to x,to y,to z
				m._ready_to_ride = false; m.menu.visible = false; m.hud.visible = false
				m.camera.look_at_from_position(Vector3(float(p[1]), float(p[2]), float(p[3])), Vector3(float(p[4]), float(p[5]), float(p[6])))
			"ride":
				m.start(true); m.ride.demo_watts = 215; m.world.set_weather(p[3]); m.ride.distance = float(p[1]); m.view = int(p[2]); m._eye = Vector3.ZERO; m._aim = Vector3.ZERO
				for i in m.bots.list.size(): m.bots.list[i].d = float(p[1]) + [9, 22, -7, 60, -40, 130, 4, 30][i]
				for i in 60: m.ride.advance(0.05); m._process(0.02)
		await snap(s[1])
	quit()
