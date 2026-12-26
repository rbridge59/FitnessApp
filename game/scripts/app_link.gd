class_name AppLink
extends Node
## Links the game to the fitness app: opens from its Play button, brings in your profile and today's workouts,
## and sends finished sessions to your history. See docs/pulse-ride.md.

signal changed
signal arrived(sport: String) ## opened from the app, and signed in
signal ask(host: String) ## the app at this address wants to link; nothing is sent until allow()
signal problem(text: String)

const SAVE := "user://app.json"
const OUTBOX := "user://outbox"
const PORT := 47811 ## a second copy hands its link to the one already running
const KINDS := {bike = "Ride", run = "Run", row = "Row"}
var url := ""
var key := ""
var name_ := ""
var profile := {}
var workouts: Array = []
var _server := TCPServer.new()
var _waiting := {}
var _sending := false


static func read_link(text: String) -> Dictionary:
	if not text.begins_with("pulseride://play?"): return {}
	var out := {}
	for part in text.get_slice("?", 1).split("&"):
		var kv := part.split("=", true, 1)
		if kv.size() == 2: out[kv[0]] = kv[1].replace("+", " ").uri_decode()
	return out if safe_url(out.get("app", "")) and out.get("code", "") != "" else {}


## https anywhere; plain http only on this PC or the home network.
static func safe_url(u: String) -> bool:
	var m := RegEx.create_from_string("^(https?)://([A-Za-z0-9.-]+)(:[0-9]{1,5})?$").search(u)
	if m == null: return false
	if m.get_string(1) == "https": return true
	return RegEx.create_from_string("^(localhost|127\\.0\\.0\\.1|192\\.168\\.[0-9]{1,3}\\.[0-9]{1,3}|10\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}|172\\.(1[6-9]|2[0-9]|3[01])\\.[0-9]{1,3}\\.[0-9]{1,3})$").search(m.get_string(2)) != null


## True if another copy is already running and has taken the link.
static func hand_over(text: String) -> bool:
	var c := StreamPeerTCP.new()
	if c.connect_to_host("127.0.0.1", PORT) != OK: return false
	for i in 20:
		c.poll()
		if c.get_status() != StreamPeerTCP.STATUS_CONNECTING: break
		OS.delay_msec(25)
	if c.get_status() != StreamPeerTCP.STATUS_CONNECTED: return false
	c.put_data((text + "\n").to_utf8_buffer())
	for i in 40: # only believe it if Pulse Ride itself answers
		c.poll()
		if c.get_available_bytes() >= 10: return c.get_utf8_string(10) == "pulse-ride"
		OS.delay_msec(50)
	return false


func _ready() -> void:
	if FileAccess.file_exists(SAVE):
		var j: Variant = JSON.parse_string(FileAccess.get_file_as_string(SAVE))
		if j is Dictionary:
			url = j.get("url", "")
			key = j.get("key", "")
			name_ = j.get("name", "")
	_server.listen(PORT, "127.0.0.1")
	if OS.get_name() == "Windows" and not OS.has_feature("editor"):
		OS.create_process(Devices.helper_path(), ["--register", OS.get_executable_path()])


func linked() -> bool: return key != ""


func _process(_dt: float) -> void:
	if not _server.is_listening() or not _server.is_connection_available(): return
	var c := _server.take_connection()
	for i in 10:
		c.poll()
		if c.get_available_bytes() > 0: break
		await get_tree().create_timer(0.05).timeout
	var n := mini(c.get_available_bytes(), 4096)
	if n == 0: return
	var said := (c.get_data(n)[1] as PackedByteArray).get_string_from_utf8().get_slice("\n", 0)
	if read_link(said).is_empty(): return
	c.put_data("pulse-ride".to_utf8_buffer())
	open(said)


func open(text: String) -> void:
	var l := read_link(text)
	if l.is_empty(): return
	_waiting = l
	DisplayServer.window_move_to_foreground()
	# Any web page can open the game, so a new address has to be agreed to first.
	if linked() and l.app == url: allow()
	else: ask.emit(l.app.get_slice("://", 1))


func allow() -> void:
	var l := _waiting
	_waiting = {}
	if l.is_empty(): return
	var body := {code = l.code}
	if l.app == url and key != "": body.key = key
	var r := await _call(l.app, "", HTTPClient.METHOD_POST, "/api/game/claim", body)
	if r.status != 200 or not r.body.get("key") is String:
		problem.emit(r.body.get("error", "Couldn't reach the fitness app. Check your internet connection."))
		return
	url = l.app
	key = r.body.key
	_take(r.body)
	_store()
	arrived.emit(KINDS.get(l.get("sport", ""), ""))
	send_waiting()


func refuse() -> void: _waiting = {}


## Fetch the latest profile and today's workouts.
func refresh() -> void:
	if not linked(): return
	var r := await _call(url, key, HTTPClient.METHOD_GET, "/api/game/me")
	if r.status == 200: _take(r.body)
	elif r.status == 401:
		key = ""
		_store()
		problem.emit("The link to your fitness app was removed. Press Play in Pulse Ride in the app to link again.")
	changed.emit()


func unlink() -> void:
	var u := url
	var k := key
	key = ""
	name_ = ""
	profile = {}
	workouts = []
	_store()
	changed.emit()
	await _call(u, k, HTTPClient.METHOD_POST, "/api/game/unlink", {})


func _take(b: Dictionary) -> void:
	name_ = str(b.get("name", ""))
	profile = b.profile if b.get("profile") is Dictionary else {}
	workouts = b.workouts if b.get("workouts") is Array and b.get("date") == Time.get_date_string_from_system() else []
	changed.emit()


## Today's workout for a sport: the one picked in the app, else the first that isn't done.
func workout_for(sport: String) -> Dictionary:
	var mine := workouts.filter(func(w: Dictionary) -> bool: return KINDS.get(w.kind, "") == sport and not w.done)
	for w: Dictionary in mine: if w.chosen: return w
	return mine[0] if mine else {}


func _store() -> void:
	var f := FileAccess.open(SAVE, FileAccess.WRITE)
	if f: f.store_string(JSON.stringify({url = url, key = key, name = name_}))


## Keeps the session on disk until the app has it, so nothing is lost offline.
func save(session: Dictionary) -> void:
	if not linked(): return
	DirAccess.make_dir_recursive_absolute(OUTBOX)
	var f := FileAccess.open(OUTBOX.path_join("%d.json" % session.stream.t0), FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(session))
		f.close()
	await send_waiting()


func waiting() -> int: return DirAccess.get_files_at(OUTBOX).size() if DirAccess.dir_exists_absolute(OUTBOX) else 0


func send_waiting() -> void:
	if _sending or not linked() or waiting() == 0: return
	_sending = true
	for name: String in DirAccess.get_files_at(OUTBOX):
		var path := OUTBOX.path_join(name)
		var s: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
		if s is Dictionary and s.has("summary"):
			var r := await _call(url, key, HTTPClient.METHOD_POST, "/api/activity/workouts", s.summary)
			if r.status == 200: r = await _call(url, key, HTTPClient.METHOD_POST, "/api/activity/stream?start=" + str(s.summary.start).uri_encode(), s.stream)
			if r.status == 200 and s.get("plan"): r = await _call(url, key, HTTPClient.METHOD_POST, "/api/plans", {plan = s.plan, id = s.summary.plannedId})
			if r.status != 200: break # try again next time
		DirAccess.remove_absolute(path)
	_sending = false
	changed.emit()


func _call(base: String, k: String, method: int, path: String, body: Variant = null) -> Dictionary:
	var h := HTTPRequest.new()
	h.timeout = 20.0
	h.max_redirects = 0 # never carry the key to another address
	add_child(h)
	var heads := PackedStringArray(["Content-Type: application/json"])
	if k != "": heads.append("X-App-Key: " + k)
	var out := {status = 0, body = {}}
	if h.request(base + path, heads, method, "" if body == null else JSON.stringify(body)) == OK:
		var r: Array = await h.request_completed
		out.status = r[1] if r[0] == HTTPRequest.RESULT_SUCCESS else 0
		var said := (r[3] as PackedByteArray).get_string_from_utf8()
		var j: Variant = JSON.parse_string(said) if said.begins_with("{") else null
		if j is Dictionary: out.body = j
	h.queue_free()
	return out
