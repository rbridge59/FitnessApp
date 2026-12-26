extends Node3D
## Pulse Ride: starts everything, moves the rider and camera, and handles keys.

const SAVE := "user://settings.json"
const SIDE := -1.7 ## keep left
## Where you wait behind the start menu
const CLIFF_TOP := 2250.0
const TOWER_BRIDGE := 4390.0
var settings := {sport = "Ride", hills = "Stays as you set it", hold = "Yes", rider_kg = 75.0, bike_kg = 9.0, difficulty = 50.0, bots = 5.0, weather = "Sunny", quality = "High", window = "Full screen"}
var world := World.new()
var route: Route
var routes := {}
var ride := Ride.new()
var devices := Devices.new()
var link := AppLink.new()
var rider: Rider
var runner: Runner
var rower: Rower
var body: Node3D ## whichever of the three is in use
var credit := Label.new() ## the map data's owners must be named on screen
var bots := Bots.new()
var camera := Camera3D.new()
var hud := Hud.new()
var menu := Menu.new()
var view := 0
var _loading: Control
var _loading_text: Label
var _time := 0.0
var _eye := Vector3.ZERO
var _aim := Vector3.ZERO
var _lean := 0.0
var _ready_to_ride := false
var _last_p := Vector3.ZERO


func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	var opened := ""
	for a in args: if a.begins_with("pulseride://"): opened = a
	if opened != "" and AppLink.hand_over(opened):
		get_tree().quit()
		return
	if FileAccess.file_exists(SAVE):
		var j: Variant = JSON.parse_string(FileAccess.get_file_as_string(SAVE))
		if j is Dictionary: for k: String in j: if settings.has(k) and typeof(settings[k]) == typeof(j[k]): settings[k] = j[k]
	if settings.window != "Full screen" or "--windowed" in args: DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
	devices.fake = "--fake-devices" in args
	_splash()
	camera.far = 14000
	camera.near = 0.08
	camera.fov = 58
	add_child(camera)
	add_child(world)
	world.progress.connect(func(_p: float, what: String) -> void: if is_instance_valid(_loading_text): _loading_text.text = "Pulse Ride\n\n" + what)
	world.quality = _quality()
	await world.build()
	routes = {coast = Route.new(), thames = Route.new("thames.json")}
	route = routes.coast
	ride.route = route
	ride.devices = devices
	bots.route = route
	add_child(devices)
	add_child(link)
	add_child(ride)
	rider = Rider.new()
	add_child(rider)
	runner = Runner.new(Color("1464d2"), Color("0b1a3a"), Color("f4f6f8"))
	add_child(runner)
	rower = Rower.new()
	add_child(rower)
	body = rider
	add_child(bots)
	var ui := CanvasLayer.new()
	add_child(ui)
	hud.ride = ride
	hud.visible = false
	ui.add_child(hud)
	credit.add_theme_font_size_override("font_size", 15)
	credit.modulate = Color(1, 1, 1, 0.8)
	credit.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	credit.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	credit.offset_right = -30
	credit.offset_top = -25
	credit.offset_bottom = -3
	ui.add_child(credit)
	menu.devices = devices
	menu.link = link
	menu.settings = settings
	ui.add_child(menu)
	menu.start_ride.connect(start)
	menu.resume_ride.connect(_resume)
	menu.finish_ride.connect(finish)
	menu.option.connect(_option)
	ride.step.connect(func(t: String) -> void: hud.say(t, 5.0))
	link.changed.connect(_use_profile)
	link.arrived.connect(func(sport: String) -> void:
		if sport != "" and not ride.riding: await _option("sport", sport)
		menu.reload())
	link.problem.connect(func(t: String) -> void: hud.say(t, 7.0); menu.tell(t))
	link.ask.connect(func(host: String) -> void: if not ride.riding: menu.ask_link(host))
	devices.shifted.connect(_shift)
	devices.problem.connect(func(t: String) -> void: hud.say(t, 7.0))
	ride.lap.connect(func(n: int, s: float) -> void: hud.say("Lap %d: %s" % [n, Hud.clock(s)], 6.0))
	for k: String in settings: if k not in ["window", "quality", "sport"]: _apply(k)
	await _change_sport()
	hud.bots = bots.list
	_ready_to_ride = true
	if opened != "": link.open(opened)
	else:
		link.refresh()
		link.send_waiting()
	if not devices.fake and FileAccess.file_exists(Devices.SAVE): devices.search() # reconnect to last time's trainer


func _splash() -> void:
	var layer := CanvasLayer.new()
	var bg := ColorRect.new()
	bg.color = Color(0.035, 0.06, 0.105)
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(bg)
	var l := Label.new()
	l.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l.add_theme_font_size_override("font_size", 34)
	bg.add_child(l)
	add_child(layer)
	_loading = Control.new()
	_loading.tree_exiting.connect(layer.queue_free)
	bg.add_child(_loading)
	_loading_text = l


## Rowing is on the Thames; riding and running are on the coast. Each place is built the first time it's needed.
func _change_sport() -> void:
	var place := "thames" if settings.sport == "Row" else "coast"
	if world.here != place:
		_ready_to_ride = false
		if not is_instance_valid(_loading): _splash()
		await world.visit(place)
	if is_instance_valid(_loading): _loading.queue_free()
	var was := ride.sport
	route = routes[place]
	if was != settings.sport and not ride.riding: ride.reset()
	ride.sport = settings.sport
	ride.route = route
	bots.route = route
	body = {Ride = rider, Run = runner, Row = rower}[settings.sport]
	for b: Node3D in [rider, runner, rower]: b.visible = b == body
	bots.set_sport(settings.sport, ride.distance)
	hud.bots = bots.list
	hud.use_route()
	credit.text = "© OpenStreetMap contributors" if route.credit != "" else ""
	_eye = Vector3.ZERO
	_aim = Vector3.ZERO
	_ready_to_ride = true


func _use_profile() -> void:
	# The app is where these are kept, so its values win.
	for k: Array in [["riderKg", "rider_kg"], ["bikeKg", "bike_kg"]]:
		var v: Variant = link.profile.get(k[0])
		if v is float and v != settings[k[1]]: _option(k[1], v)
	if link.profile.get("ftp") is float: hud.ftp = link.profile.ftp


func start(demo: bool, workout := {}) -> void:
	ride.reset()
	ride.workout = Workout.new(workout) if workout else null
	ride.demo = demo
	ride.start()
	bots.restart()
	menu.visible = false
	hud.visible = true
	if ride.sport == "Row": hud.say("W and S change your power" if demo else "Row when you're ready", 5.0)
	elif ride.sport == "Run": hud.say("W and S change your speed" if demo else "Start the belt when you're ready", 6.0)
	else: hud.say("Keep pedalling" if not demo else "W and S change your power", 5.0)


func _resume() -> void:
	menu.visible = false
	ride.riding = true


func finish() -> void:
	ride.riding = false
	devices.level()
	var path := ride.save()
	var v := ride.distance / maxf(ride.moving, 1.0)
	var s := "%.2f km in %s, %saverage %s." % [ride.distance / 1000.0, Hud.clock(ride.moving), "%d m climbed, " % roundi(ride.climbed) if ride.sport != "Row" else "",
		{Ride = "%d W" % ride.average_power(), Run = Hud.pace(v) + " a km", Row = "%s /500 m, %d W" % [Hud.split(v), ride.average_power()]}[ride.sport]]
	if ride.sport == "Run" and devices.belt > 0.0: s = "The belt is still moving. Stop it on the treadmill.\n\n" + s
	if path != "": s += "\n\nSaved to %s. You can upload that file to Garmin Connect or Strava." % path
	elif ride.samples.size() > 1: s += "\n\nThe file couldn't be saved to your Documents folder."
	var session := ride.session()
	if link.linked() and session: s += "\n\nSaving to your fitness app."
	hud.visible = false
	menu.open("done", s)
	if link.linked() and session:
		await link.save(session)
		menu.finish_note("Saving to your fitness app.", "Saved to your fitness app's history." if link.waiting() == 0 else "Your fitness app can't be reached. This will be sent next time the game is open and online.")


func _shift(by: int) -> void:
	if ride.sport != "Ride": return
	ride.shift(by)
	hud.say("Gear %d" % ride.gear, 1.2)


func _option(key: String, value: Variant) -> void:
	settings[key] = value
	var f := FileAccess.open(SAVE, FileAccess.WRITE)
	if f: f.store_string(JSON.stringify(settings))
	await _apply(key)


func _apply(key: String) -> void:
	match key:
		"sport":
			await _change_sport()
		"hold": ride.hold_power = settings.hold == "Yes"
		"hills":
			ride.follow_hills = settings.hills == "Follows the hills"
			if not ride.follow_hills: devices.level()
		"rider_kg": ride.rider_kg = settings.rider_kg
		"bike_kg": ride.bike_kg = settings.bike_kg
		"difficulty": ride.difficulty = settings.difficulty / 100.0
		"bots":
			bots.set_count(int(settings.bots), ride.distance)
			hud.bots = bots.list
		"weather": world.set_weather(settings.weather)
		"quality": world.set_quality(_quality())
		"window": DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN if settings.window == "Full screen" else DisplayServer.WINDOW_MODE_WINDOWED)


func _quality() -> World.Quality: return maxi(0, ["Low", "Medium", "High", "Ultra"].find(settings.quality)) as World.Quality


func _unhandled_key_input(e: InputEvent) -> void:
	if not e.pressed or not _ready_to_ride: return
	match e.keycode:
		KEY_ESCAPE:
			if menu.visible and menu._mode == "paused": _resume()
			elif not menu.visible:
				ride.riding = false
				menu.open("paused")
		KEY_EQUAL, KEY_PLUS, KEY_KP_ADD, KEY_UP: if not menu.visible: _shift(1)
		KEY_MINUS, KEY_KP_SUBTRACT, KEY_DOWN: if not menu.visible: _shift(-1)
		KEY_C: view = (view + 1) % 4
		KEY_H: hud.visible = not hud.visible
		KEY_W, KEY_S:
			var up := 1.0 if e.keycode == KEY_W else -1.0
			if ride.sport == "Run": ride.demo_kmh = clampf(ride.demo_kmh + 0.5 * up, 0, 22)
			else: ride.demo_watts = clampf(ride.demo_watts + 10 * up, 0, 1000)


func _process(dt: float) -> void:
	if not _ready_to_ride: return
	_time += dt
	var before := ride.distance
	ride.draft = 1.0
	if ride.sport == "Ride": for b in bots.list: if b.d - ride.distance > 0.8 and b.d - ride.distance < 6.0: ride.draft = 0.75
	ride.advance(dt)
	bots.advance(dt, ride.riding, ride.distance, SIDE)
	bots.visible = ride.sport != "Row" or not menu.visible or menu._mode == "paused"
	# Behind the start menu you wait somewhere with a view; the ride itself starts elsewhere.
	var d := (CLIFF_TOP if ride.sport != "Row" else TOWER_BRIDGE) if menu.visible and menu._mode != "paused" else ride.distance
	var f := route.heading(d)
	var right := f.cross(Vector3.UP).normalized()
	body.position = route.at(d) + (Vector3.ZERO if body == rower else right * SIDE + Vector3(0, 0.005, 0))
	body.basis = Basis.looking_at(f, Vector3.UP)
	_lean = lerpf(_lean, clampf(ride.speed * ride.speed * route.bend(d) / 9.81, -0.5, 0.5), 1.0 - exp(-3.0 * dt))
	if body == rower:
		# Still water and resting oars until you pull.
		if menu.visible and menu._mode != "paused": rower.animate(dt, 18.0, 2.5)
		elif ride.riding: rower.animate(dt, maxf(ride.cadence, 16.0) if ride.speed > 0.4 else 0.0, ride.speed)
		_move_camera(dt, f, right)
		return
	if body == runner:
		runner.animate(dt if ride.riding else 0.0, ride.speed if ride.riding or menu._mode == "paused" else 0.0, route.grade(d) / 100.0)
		_move_camera(dt, f, right)
		return
	# A trainer that doesn't report cadence still gets moving legs.
	var legs := ride.cadence if ride.cadence > 0 else (80.0 if ride.power > 15 else 0.0)
	rider.animate(dt, ride.distance - before, legs if ride.riding else 0.0, _lean, clampf(ride.power / 500.0, 0, 1))
	_move_camera(dt, f, right)


func _move_camera(dt: float, f: Vector3, right: Vector3) -> void:
	var p := body.position
	var on_foot := body == runner
	var eye: Vector3
	var aim: Vector3
	if menu.visible and menu._mode != "paused":
		# Drift slowly around the rider behind the menu, looking out to sea
		var a := 0.45 + 0.35 * sin(_time * 0.12)
		var out := (f * sin(a) - right * cos(a))
		eye = p + out * 4.6 + Vector3(0, 1.35, 0)
		aim = p + Vector3(0, 1.05, 0) + out.cross(Vector3.UP).normalized() * 1.2
		if body == rower: # down river, with Tower Bridge behind
			eye = p - f * 7.5 - right * (3.2 + 0.8 * sin(_time * 0.12)) + Vector3(0, 1.7, 0)
			aim = p + f * 14.0 - right * 6.0 + Vector3(0, 3.6, 0)
	else:
		if body == rower:
			match view:
				0:
					eye = p - f * 9.5 + right * 1.5 + Vector3(0, 3.1, 0)
					aim = p + f * 5.0 + Vector3(0, 1.2, 0)
				1:
					eye = p + right * 6.0 + f * 1.8 + Vector3(0, 1.5, 0)
					aim = p + Vector3(0, 0.65, 0)
				2: # what the rower sees, looking back over the stern
					eye = p + Vector3(0, 1.17, 0) + f * 0.12
					aim = p - f * 20.0 + Vector3(0, 0.9, 0)
				_:
					eye = p - f * 21.0 + right * 7.0 + Vector3(0, 10.5, 0)
					aim = p + f * 16.0
		else: match view:
			0:
				eye = p - f * (3.9 if on_foot else 5.0) + right * 0.55 + Vector3(0, 2.25, 0)
				aim = p + route.heading(ride.distance + 14.0) * 7.0 + Vector3(0, 1.0, 0)
			1:
				eye = p + right * 4.0 + f * 1.6 + Vector3(0, 1.15, 0)
				aim = p + f * 0.4 + Vector3(0, 0.95, 0)
			2:
				eye = p + f * 0.35 + Vector3(0, 1.62, 0)
				aim = p + f * 20.0 + Vector3(0, 0.9, 0)
			_:
				eye = p - f * 10.0 + right * 3.5 + Vector3(0, 4.6, 0)
				aim = p + f * 7.0
	rower.hide_rower(view == 2 and not menu.visible)
	rider._upper.visible = menu.visible or view != 2
	runner.visible = on_foot and (menu.visible or view != 2)
	var k := 1.0 if _eye == Vector3.ZERO or eye.distance_to(_eye) > 40.0 else 1.0 - exp(-(6.0 if view != 2 else 40.0) * dt)
	# Ease the offset from the rider, not the camera itself, so it never falls behind at speed.
	_eye = p + (_eye - _last_p).lerp(eye - p, k) if _eye != Vector3.ZERO else eye
	_aim = p + (_aim - _last_p).lerp(aim - p, k) if _aim != Vector3.ZERO else aim
	_last_p = p
	camera.look_at_from_position(_eye, _aim)
