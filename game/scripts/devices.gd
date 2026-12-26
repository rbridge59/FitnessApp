class_name Devices
extends Node
## Talks to ride-bridge, the small helper program that does the Bluetooth. See bridge/README.md.

signal found(device: Dictionary)
signal changed
signal shifted(direction: int)
signal problem(text: String)

const SAVE := "user://devices.json"
var fake := false
var searching := false
var ready_ := false
var known := {} ## id -> {id, name, kind, state, msg}
var power := 0.0
var cadence := 0.0
var heart_rate := 0
var belt := 0.0 ## treadmill speed, km/h
var belt_incline := 0.0
var _belt_heard := -100.0
var row_speed := 0.0 ## m/s, from the rower's split
var row_power := 0.0
var row_rate := 0.0 ## strokes a minute
var _row_heard := -100.0
var _incline := -1.0 ## the last incline we asked for; -1 until we ask
var last_data := -100.0
var last_sent: Array = [] ## bytes the pretend trainer received; used by tests
var _server := TCPServer.new()
var _peer: StreamPeerTCP
var _pid := -1
var _buf := PackedByteArray()
var _remembered := {}
var _clock := 0.0
var _load_key := ""


func _ready() -> void:
	if FileAccess.file_exists(SAVE):
		var j: Variant = JSON.parse_string(FileAccess.get_file_as_string(SAVE))
		if j is Dictionary: _remembered = j


static func helper_path() -> String:
	var exe := "ride-bridge.exe" if OS.get_name() == "Windows" else "ride-bridge"
	for p: String in [OS.get_executable_path().get_base_dir().path_join(exe), ProjectSettings.globalize_path("res://../bridge/target/release/" + exe), ProjectSettings.globalize_path("res://../bridge/target/debug/" + exe)]:
		if FileAccess.file_exists(p): return p
	return ""


func start() -> void:
	if _pid > 0 and OS.is_process_running(_pid): return
	var path := helper_path()
	if path == "":
		problem.emit("ride-bridge is missing. Keep it in the same folder as Pulse Ride.")
		return
	if not _server.is_listening(): _server.listen(0, "127.0.0.1")
	var args := [str(_server.get_local_port())]
	if fake: args.append("--fake")
	ready_ = false
	_peer = null
	_pid = OS.create_process(path, args)
	if _pid <= 0: problem.emit("Windows wouldn't start ride-bridge. Check that antivirus hasn't blocked it.")


func search(on := true) -> void:
	searching = on
	if on: start()
	_send({cmd = "scan" if on else "stop_scan"})
	changed.emit()


func connect_to(id: String) -> void:
	var d: Dictionary = known[id]
	if d.state in ["connecting", "connected"]: return # the helper answers only the first ask
	d.state = "connecting"
	d.msg = ""
	_send({cmd = "connect", id = id, kind = d.kind, name = d.name})
	changed.emit()


func disconnect_from(id: String) -> void:
	_remembered.erase(id)
	_store()
	_send({cmd = "disconnect", id = id})


func has(kind: String) -> bool: return known.values().any(func(d: Dictionary) -> bool: return d.kind == kind and d.state == "connected")


func set_load(l: Dictionary) -> void:
	# Round first, so tiny changes don't keep moving the CLIMB.
	var m := {cmd = "sim", grade = snappedf(l.grade, 0.1), crr = snappedf(l.crr, 0.0001), cw = snappedf(l.cw, 0.01)}
	var key := str(m)
	if key != _load_key and _send(m): _load_key = key


## Tilts the treadmill. Its speed is only ever changed by the person on it.
func set_incline(pct: float) -> void:
	if not is_equal_approx(pct, _incline) and has("treadmill") and _send({cmd = "incline", pct = pct}): _incline = pct


## Puts the treadmill flat again, if we were the ones who tilted it.
func level() -> void: if _incline > 0.0: set_incline(0.0)


## The trainer holds this power by itself, whatever the gear or slope.
func set_erg(watts: int) -> void:
	var key := "erg %d" % watts
	if key != _load_key and _send({cmd = "erg", watts = watts}): _load_key = key


func _send(m: Dictionary) -> bool:
	if not ready_ or _peer == null: return false
	return _peer.put_data((JSON.stringify(m) + "\n").to_utf8_buffer()) == OK


func _store() -> void:
	if fake: return
	var f := FileAccess.open(SAVE, FileAccess.WRITE)
	if f: f.store_string(JSON.stringify(_remembered))


func _process(dt: float) -> void:
	_clock += dt
	if _server.is_listening() and _server.is_connection_available(): _peer = _server.take_connection()
	if _peer == null: return
	_peer.poll()
	if _peer.get_status() != StreamPeerTCP.STATUS_CONNECTED:
		_peer = null
		ready_ = false
		for d: Dictionary in known.values(): if d.state != "found": d.state = "lost"
		problem.emit("The Bluetooth helper stopped. Open Devices and search again.")
		changed.emit()
		return
	var n := _peer.get_available_bytes()
	if n > 0: _buf.append_array(_peer.get_data(n)[1])
	while true:
		var i := _buf.find(10)
		if i < 0: break
		var m: Variant = JSON.parse_string(_buf.slice(0, i).get_string_from_utf8())
		_buf = _buf.slice(i + 1)
		if m is Dictionary: _handle(m)
	if _clock - last_data > 4.0:
		power = 0.0 # nothing heard: don't keep riding on the last number
		cadence = 0.0
	if _clock - _belt_heard > 4.0: belt = 0.0
	if _clock - _row_heard > 5.0: # some rowers only speak once a stroke
		row_speed = 0.0
		row_power = 0.0
		row_rate = 0.0


func _handle(m: Dictionary) -> void:
	match m.ev:
		"ready":
			ready_ = true
			_load_key = ""
			if searching: _send({cmd = "scan"})
		"found":
			if known.has(m.id) and known[m.id].state in ["connected", "connecting"]: return
			known[m.id] = {id = m.id, name = m.name, kind = m.kind, state = "found", msg = ""}
			found.emit(known[m.id])
			if _remembered.has(m.id): connect_to(m.id)
		"connected":
			if not known.has(m.id): return
			known[m.id].state = "connected"
			known[m.id].kind = m.kind # the machine itself knows best
			if m.kind == "treadmill": _incline = -1.0
			known[m.id].msg = "" if m.kind != "trainer" or m.control else "Shows power, but can't set resistance"
			_remembered[m.id] = m.name
			_store()
			_load_key = ""
		"lost":
			if not known.has(m.id): return
			known[m.id].state = "retrying" if m.retrying else "found"
			known[m.id].msg = m.msg
			if m.kind == "hr": heart_rate = 0
			if m.msg != "Disconnected": problem.emit("%s: %s" % [known[m.id].name, m.msg])
		"bike":
			last_data = _clock
			if m.power != null: power = maxf(0.0, m.power)
			cadence = m.cadence if m.cadence != null else 0.0
			if m.hr != null and m.hr > 0 and not has("hr"): heart_rate = int(m.hr)
			return
		"treadmill":
			if m.speed != null:
				belt = maxf(0.0, m.speed)
				_belt_heard = _clock
			if m.incline != null: belt_incline = m.incline
			if m.hr != null and m.hr > 0 and not has("hr"): heart_rate = int(m.hr)
			return
		"rower":
			_row_heard = _clock
			if m.rate != null: row_rate = m.rate
			# Rowers send a split, watts or both. Each can be worked out from the other.
			if m.split != null:
				row_speed = 500.0 / m.split if m.split > 0 else 0.0
				row_power = m.power if m.power != null else Physics.row_watts(row_speed)
			elif m.power != null:
				row_power = maxf(0.0, m.power)
				row_speed = Physics.row_speed(row_power)
			if m.hr != null and m.hr > 0 and not has("hr"): heart_rate = int(m.hr)
			return
		"hr":
			heart_rate = int(m.bpm)
			return
		"shift":
			shifted.emit(int(m.dir))
			return
		"sent":
			last_sent = m.bytes
			return
		"error":
			searching = false
			problem.emit(m.msg)
	changed.emit()


func _exit_tree() -> void:
	# Closing the link tells the helper to level the trainer and quit by itself.
	if _peer: _peer.disconnect_from_host()
	_server.stop()
