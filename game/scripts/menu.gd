class_name Menu
extends Control
## Start screen, devices and settings. Works with a mouse, keyboard or game controller.

const WORDS := {
	Ride = {machine = "trainer", name = "trainer", just = "Just ride", start = "Start riding", others = "Other riders", wake = "Pedal, or press a button,"},
	Run = {machine = "treadmill", name = "treadmill", just = "Just run", start = "Start running", others = "Other runners", wake = "Switch it on, or start the belt,"},
	Row = {machine = "rower", name = "rowing machine", just = "Just row", start = "Start rowing", others = "Other boats", wake = "Take a few strokes"}}
signal start_ride(demo: bool, workout: Dictionary)
signal finish_ride
signal resume_ride
signal option(name: String, value: Variant)

var devices: Devices
var link: AppLink
var settings: Dictionary
var _side: VBoxContainer
var _body: VBoxContainer
var _title: Label
var _mode := "start" ## start, paused or done
var _page := "ride"
var _summary := ""
var _asking := "" ## address of an app that wants to link
var _told := ""


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	theme = _theme()
	var dim := ColorRect.new()
	dim.color = Color(0.02, 0.04, 0.08, 0.10)
	dim.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	dim.mouse_filter = MOUSE_FILTER_IGNORE
	add_child(dim)
	var panel := PanelContainer.new()
	panel.set_anchors_and_offsets_preset(PRESET_LEFT_WIDE)
	panel.offset_right = 640
	add_child(panel)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 18)
	panel.add_child(col)
	_title = Label.new()
	_title.add_theme_font_size_override("font_size", 54)
	col.add_child(_title)
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 10)
	col.add_child(tabs)
	for p: Array in [["ride", "Start"], ["devices", "Devices"], ["settings", "Settings"]]:
		var b := Button.new()
		b.text = p[1]
		b.toggle_mode = true
		b.size_flags_horizontal = SIZE_EXPAND_FILL
		b.name = p[0]
		b.pressed.connect(func() -> void: _show(p[0]))
		tabs.add_child(b)
	_side = col
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	col.add_child(scroll)
	_body = VBoxContainer.new()
	_body.size_flags_horizontal = SIZE_EXPAND_FILL
	_body.add_theme_constant_override("separation", 14)
	scroll.add_child(_body)
	devices.changed.connect(func() -> void: if visible and _page in ["devices", "ride"]: _show(_page))
	devices.found.connect(func(_d: Dictionary) -> void: if visible and _page == "devices": _show(_page))
	link.changed.connect(reload)
	open("start")


func open(mode: String, summary := "") -> void:
	_mode = mode
	_summary = summary
	_told = ""
	visible = true
	_show("ride")


func reload() -> void: if visible and _page != "devices": _show(_page)


func tell(t: String) -> void:
	_told = t
	reload()


func finish_note(old: String, new: String) -> void:
	_summary = _summary.replace(old, new)
	reload()


func ask_link(host: String) -> void:
	_asking = host
	if not visible: open("start")
	else: _show("ride")


func _show(page: String) -> void:
	var focus := get_viewport().gui_get_focus_owner()
	var had: String = (focus as Button).text if focus is Button and _body.is_ancestor_of(focus) else ""
	_page = page
	_title.text = {"start": "Pulse Ride", "paused": "Paused", "done": settings.sport + " finished"}[_mode]
	for b: Button in _side.get_child(1).get_children(): b.set_pressed_no_signal(b.name == page)
	for c in _body.get_children():
		_body.remove_child(c)
		c.queue_free()
	call("_page_" + page)
	for c in _body.find_children("*", "Button", true, false): if c.text == had and had != "": c.grab_focus()


func _page_ride() -> void:
	if _asking != "":
		_head("Link to your fitness app?")
		_note("%s wants to link with Pulse Ride. It will get the sessions you finish here, and send your profile and workouts." % _asking, Color.WHITE)
		_note("Only say yes if that's your own fitness app and you just pressed Play in Pulse Ride.")
		_button("Yes, link it", func() -> void:
			_asking = ""
			link.allow()
			_show("ride"), true)
		_button("No", func() -> void:
			_asking = ""
			link.refuse()
			_show("ride")).grab_focus()
		return
	if _told != "": _note(_told, Color("ffc9a8"))
	if _summary != "": _note(_summary, Color.WHITE)
	if _mode == "paused":
		if settings.sport == "Run" and devices.belt > 0: _note("The belt keeps moving until you stop it on the treadmill.", Color("ffc9a8"))
		_button("Carry on", func() -> void: resume_ride.emit(), true).grab_focus()
		_button("Finish and save", func() -> void: finish_ride.emit())
	else:
		_note("River Thames, central London. A 10 km loop from Lambeth down to Tower Bridge and back, under the real bridges." if settings.sport == "Row" else "British Coast. An 8.4 km loop with 96 m of climbing: harbour, sea front, chalk cliffs, woods and farm lanes.")
		_choice("What are you doing?", "sport", ["Ride", "Run", "Row"])
		var words: Dictionary = WORDS[settings.sport]
		var machine: String = words.machine
		var w := link.workout_for(settings.sport)
		if w:
			var secs := 0.0
			for s: Dictionary in w.steps: secs += s.seconds
			_note("%s: %s, %d minutes." % ["Your workout" if w.chosen else "Planned for today", w.name, roundi(secs / 60.0)], Color.WHITE)
		if devices.has(machine):
			if w: _button("Start workout", func() -> void: start_ride.emit(false, w), true).grab_focus()
			var b := _button(words.just if w else words.start, func() -> void: start_ride.emit(false, {}), not w)
			if not w: b.grab_focus()
		else:
			_button("Connect your " + words.name, func() -> void: _show("devices"), true).grab_focus()
		_button("%s without a %s" % [settings.sport, words.name], func() -> void: start_ride.emit(true, w))
	if settings.sport == "Run": _note("Use the treadmill's own buttons, or its safety key, to start, speed up and stop. Pulse Ride never changes the belt's speed.")
	_note("Keys: %sC changes the camera, H hides the numbers, Esc opens this menu. Without a %s." % ["+ and − change gear, " if settings.sport == "Ride" else "", "treadmill, W and S change your speed" if settings.sport == "Run" else WORDS[settings.sport].name + ", W and S change your power"])
	_button("Quit", func() -> void: get_tree().quit())


func _page_devices() -> void:
	var words: Dictionary = WORDS[settings.sport]
	_note("Close any other app that uses your %s first. It only talks to one at a time." % (words.name + (", such as Zwift or the Wahoo app," if settings.sport == "Ride" else "")))
	_button("Stop searching" if devices.searching else "Search for devices", func() -> void: devices.search(not devices.searching), true)
	for kind: Array in [[words.machine, words.name[0].to_upper() + words.name.substr(1)], ["hr", "Heart rate"]] + ([["controller", "Gear buttons"]] if settings.sport == "Ride" else []):
		var list := devices.known.values().filter(func(d: Dictionary) -> bool: return d.kind == kind[0])
		_head(kind[1])
		if list.is_empty(): _note("Searching. %s to wake it up." % words.wake if devices.searching else "None found yet.")
		for d: Dictionary in list:
			var on: bool = d.state in ["connected", "retrying", "connecting"]
			var label: String = {"found": "Connect", "connecting": "Connecting", "connected": "Connected", "retrying": "Reconnecting", "lost": "Lost"}[d.state]
			_button("%s    %s" % [d.name, label], func() -> void: devices.disconnect_from(d.id) if on else devices.connect_to(d.id))
			if d.msg != "": _note(d.msg, Color("ffc9a8"))


func _page_settings() -> void:
	_slider("Your weight", "rider_kg", 40, 140, 1, "%d kg")
	if settings.sport == "Run":
		_choice("Treadmill incline", "hills", ["Stays as you set it", "Follows the hills"])
		_note("If it follows the hills, the treadmill tilts by itself as the road climbs, half a percent at a time, and goes flat again when you finish.")
	elif settings.sport == "Ride": _slider("Bike weight", "bike_kg", 5, 20, 0.5, "%.1f kg")
	if settings.sport != "Row":
		_slider("Hill strength", "difficulty", 0, 100, 5, "%d%%")
		_note("How much of each hill your treadmill copies, if it follows them." if settings.sport == "Run" else "How much of each hill your trainer and CLIMB copy. It doesn't change your speed.")
	_slider(WORDS[settings.sport].others, "bots", 0, 8, 1, "%d")
	if settings.sport == "Ride":
		_choice("Trainer holds workout power", "hold", ["Yes", "No"])
	_head("Fitness app")
	if link.linked():
		_note("Linked to %s as %s. Finished sessions go to your history.%s" % [link.url.get_slice("://", 1), link.name_, " %d waiting to be sent." % link.waiting() if link.waiting() else ""])
		_button("Unlink", link.unlink)
	else: _note("Not linked. On this PC, open your fitness app, go to Bike, Treadmill or Rower and press Play in Pulse Ride.")
	_choice("Weather", "weather", World.WEATHER.keys())
	_choice("Graphics", "quality", ["Low", "Medium", "High", "Ultra"])
	_choice("Window", "window", ["Full screen", "Window"])


func _head(t: String) -> void:
	var l := Label.new()
	l.text = t
	l.add_theme_font_size_override("font_size", 26)
	_body.add_child(l)


func _note(t: String, colour := Color(0.74, 0.8, 0.88)) -> void:
	var l := Label.new()
	l.text = t
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_font_size_override("font_size", 21)
	l.add_theme_color_override("font_color", colour)
	_body.add_child(l)


func _button(t: String, act: Callable, main := false) -> Button:
	var b := Button.new()
	b.text = t
	b.custom_minimum_size.y = 64
	b.pressed.connect(act)
	if main:
		for s: String in ["normal", "hover"]:
			var f: StyleBoxFlat = theme.get_stylebox(s, "Button").duplicate()
			f.bg_color = Hud.ORANGE if s == "normal" else Hud.ORANGE.lightened(0.12)
			b.add_theme_stylebox_override(s, f)
	_body.add_child(b)
	return b


func _slider(t: String, key: String, lo: float, hi: float, step: float, fmt: String) -> void:
	var row := HBoxContainer.new()
	var name_ := Label.new()
	name_.text = t
	name_.custom_minimum_size.x = 220
	var s := HSlider.new()
	s.min_value = lo
	s.max_value = hi
	s.step = step
	s.value = settings[key]
	s.size_flags_horizontal = SIZE_EXPAND_FILL
	s.size_flags_vertical = SIZE_SHRINK_CENTER
	var v := Label.new()
	v.text = fmt % settings[key]
	v.custom_minimum_size.x = 100
	v.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	s.value_changed.connect(func(x: float) -> void:
		v.text = fmt % x
		option.emit(key, x))
	for c: Control in [name_, s, v]: row.add_child(c)
	_body.add_child(row)


func _choice(t: String, key: String, items: Array) -> void:
	_head(t)
	var row := HFlowContainer.new()
	for i in items.size():
		var b := Button.new()
		b.text = items[i]
		b.toggle_mode = true
		b.set_pressed_no_signal(settings[key] == items[i])
		b.pressed.connect(func() -> void:
			option.emit(key, items[i])
			_show(_page))
		row.add_child(b)
	_body.add_child(row)


func _theme() -> Theme:
	var th := Theme.new()
	th.default_font_size = 24
	var box := func(c: Color, border := Color.TRANSPARENT) -> StyleBoxFlat:
		var s := StyleBoxFlat.new()
		s.bg_color = c
		s.set_corner_radius_all(12)
		s.content_margin_left = 22
		s.content_margin_right = 22
		s.content_margin_top = 12
		s.content_margin_bottom = 12
		if border.a > 0:
			s.border_color = border
			s.set_border_width_all(3)
		return s
	th.set_stylebox("normal", "Button", box.call(Color(1, 1, 1, 0.10)))
	th.set_stylebox("hover", "Button", box.call(Color(1, 1, 1, 0.18)))
	th.set_stylebox("pressed", "Button", box.call(Color(0.16, 0.42, 0.78)))
	th.set_stylebox("hover_pressed", "Button", box.call(Color(0.2, 0.48, 0.85)))
	var f: StyleBoxFlat = box.call(Color.TRANSPARENT, Color.WHITE)
	f.draw_center = false
	th.set_stylebox("focus", "Button", f)
	var p: StyleBoxFlat = box.call(Color(0.035, 0.06, 0.105, 0.90))
	p.set_corner_radius_all(0)
	p.set_content_margin_all(44)
	th.set_stylebox("panel", "PanelContainer", p)
	return th
