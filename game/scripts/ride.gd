class_name Ride
extends Node
## One ride: turns power into movement along the route, tells the trainer the slope, and records it all.

signal lap(number: int, seconds: float)

var route: Route
var devices: Devices
var riding := false
var rider_kg := 75.0
var bike_kg := 9.0
var difficulty := 0.5 ## how much of a hill the trainer feels, 0..1
var gear := Physics.MIDDLE_GEAR
var demo := false ## ride without a trainer
var demo_watts := 180.0

var speed := 0.0 ## m/s
var distance := 0.0
var moving := 0.0
var climbed := 0.0
var power := 0.0
var cadence := 0.0
var grade := 0.0
var draft := 1.0
var samples: Array = []
var best_lap := 0.0
var _lap_started := 0.0
var _tick := 0.0
var _load := 0.0
var _smooth: Array[float] = []


func start() -> void:
	riding = true


func reset() -> void:
	riding = false
	speed = 0.0
	distance = 0.0
	moving = 0.0
	climbed = 0.0
	samples.clear()
	_lap_started = 0.0
	best_lap = 0.0
	_smooth.clear()


func shift(by: int) -> void: gear = clampi(gear + by, 1, Physics.GEARS)


func advance(dt: float) -> void:
	grade = route.grade(distance)
	if not riding:
		_send_load(dt, 0.0)
		return
	if demo:
		power = move_toward(power, demo_watts + sin(moving * 0.9) * 6.0, 160.0 * dt)
		cadence = 0.0 if power < 5 else 84.0 + sin(moving * 0.23) * 4.0 - clampf(grade, -4, 8) * 1.6
	else:
		power = devices.power
		cadence = devices.cadence
	var was := distance
	var y := route.at(distance).y
	# Small steps keep the sums steady even if a frame takes a long time.
	var left := minf(dt, 1.0)
	while left > 0.0:
		var h := minf(left, 0.05)
		speed = Physics.step(speed, power, route.grade(distance), h, rider_kg + bike_kg, 0.32 * draft)
		distance += speed * h
		left -= h
	if speed > 0.3: moving += dt
	climbed += maxf(0.0, route.at(distance).y - y)
	if int(distance / route.length) > int(was / route.length):
		var secs := moving - _lap_started
		_lap_started = moving
		if best_lap == 0.0 or secs < best_lap: best_lap = secs
		lap.emit(int(distance / route.length), secs)
	_send_load(dt, grade)
	_tick += dt
	if _tick >= 1.0:
		_tick = fmod(_tick, 1.0)
		_record()


func _send_load(dt: float, g: float) -> void:
	_load += dt
	if _load < 0.5 or devices == null: return
	_load = 0.0
	# Downhills are halved again so the trainer keeps something to push against.
	devices.set_load(Physics.trainer_load(g * difficulty * (1.0 if g > 0 else 0.5), gear))


func _record() -> void:
	_smooth.append(power)
	if _smooth.size() > 3: _smooth.pop_front()
	if speed < 0.3 and samples.is_empty(): return
	var ll := route.lat_lon(distance)
	samples.append({t = int(Time.get_unix_time_from_system()), d = distance, v = speed, alt = route.at(distance).y, lat = ll.x, lon = ll.y, power = roundi(power),
		cad = roundi(cadence) if cadence > 0 else null, hr = devices.heart_rate if devices and devices.heart_rate > 0 else null})


func shown_power() -> int:
	if _smooth.is_empty(): return roundi(power)
	return roundi(_smooth.reduce(func(a: float, b: float) -> float: return a + b, 0.0) / _smooth.size())


func average_power() -> int:
	if samples.is_empty(): return 0
	return roundi(samples.reduce(func(a: float, s: Dictionary) -> float: return a + s.power, 0.0) / samples.size())


## Saves to Documents/Pulse Ride and returns the path, or "" if there was nothing to save.
func save(folder := "") -> String:
	if samples.size() < 2: return ""
	if folder == "": folder = OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS).path_join("Pulse Ride")
	DirAccess.make_dir_recursive_absolute(folder)
	var path := folder.path_join("British Coast %s.fit" % Time.get_datetime_string_from_system().replace("T", " ").replace(":", "."))
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null: return ""
	f.store_buffer(Fit.encode(samples, moving, climbed))
	return path
