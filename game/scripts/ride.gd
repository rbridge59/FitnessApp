class_name Ride
extends Node
## One ride or run: moves along the route, tells the trainer or treadmill the slope, and records it all.
## A bike turns power into speed. On a treadmill the speed is simply the belt's.

signal lap(number: int, seconds: float)

var route: Route
var devices: Devices
var sport := "Ride" ## Ride or Run
var riding := false
var rider_kg := 75.0
var bike_kg := 9.0
var difficulty := 0.5 ## how much of a hill the trainer feels, 0..1
var gear := Physics.MIDDLE_GEAR
var demo := false ## ride without a trainer
var demo_watts := 180.0
var demo_kmh := 9.0
var follow_hills := false ## tilt the treadmill with the route; only when asked for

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
var _tilt := 0.0
var _tilt_wait := 0.0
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
	power = 0.0
	cadence = 0.0
	_tilt = 0.0
	_tilt_wait = 0.0


func shift(by: int) -> void: gear = clampi(gear + by, 1, Physics.GEARS)


func advance(dt: float) -> void:
	grade = route.grade(distance)
	if not riding:
		_send_load(dt, 0.0)
		return
	var was := distance
	var y := route.at(distance).y
	if sport == "Run": _run(dt)
	else: _pedal(dt)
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


func _run(dt: float) -> void:
	# Treadmills report about once a second, so ease between readings.
	speed = move_toward(speed, (demo_kmh if demo else devices.belt) / 3.6, 1.2 * dt)
	distance += speed * dt
	if demo or not follow_hills: return
	_tilt_wait -= dt
	if _tilt_wait > 0.0 or speed < 0.3: return
	# Uphill only, in half-percent steps and never faster than one step every three seconds.
	var want := snappedf(maxf(0.0, route.grade(distance + speed * 5.0)) * difficulty, 0.5)
	_tilt = move_toward(_tilt, want, 0.5)
	_tilt_wait = 3.0
	devices.set_incline(_tilt)


func _pedal(dt: float) -> void:
	if demo:
		power = move_toward(power, demo_watts + sin(moving * 0.9) * 6.0, 160.0 * dt)
		cadence = 0.0 if power < 5 else 84.0 + sin(moving * 0.23) * 4.0 - clampf(grade, -4, 8) * 1.6
	else:
		power = devices.power
		cadence = devices.cadence
	# Small steps keep the sums steady even if a frame takes a long time.
	var left := minf(dt, 1.0)
	while left > 0.0:
		var h := minf(left, 0.05)
		speed = Physics.step(speed, power, route.grade(distance), h, rider_kg + bike_kg, 0.32 * draft)
		distance += speed * h
		left -= h


func _send_load(dt: float, g: float) -> void:
	_load += dt
	if _load < 0.5 or devices == null or sport != "Ride": return
	_load = 0.0
	# Downhills are halved again so the trainer keeps something to push against.
	devices.set_load(Physics.trainer_load(g * difficulty * (1.0 if g > 0 else 0.5), gear))


func _record() -> void:
	_smooth.append(power)
	if _smooth.size() > 3: _smooth.pop_front()
	if speed < 0.3 and samples.is_empty(): return
	var ll := route.lat_lon(distance)
	samples.append({t = int(Time.get_unix_time_from_system()), d = distance, v = speed, alt = route.at(distance).y, lat = ll.x, lon = ll.y, power = roundi(power) if sport == "Ride" else null,
		cad = roundi(cadence) if cadence > 0 else null, hr = devices.heart_rate if devices and devices.heart_rate > 0 else null})


func shown_power() -> int:
	if _smooth.is_empty(): return roundi(power)
	return roundi(_smooth.reduce(func(a: float, b: float) -> float: return a + b, 0.0) / _smooth.size())


func average_power() -> int:
	if samples.is_empty() or sport != "Ride": return 0
	return roundi(samples.reduce(func(a: float, s: Dictionary) -> float: return a + s.power, 0.0) / samples.size())


## Rough energy used. A run costs about 1 kcal per kg per km; on a bike 1 kJ at the pedals is about 1 kcal burned.
func calories() -> float:
	return rider_kg * distance / 1000.0 if sport == "Run" else average_power() * samples.size() / 1000.0


## Saves to Documents/Pulse Ride and returns the path, or "" if there was nothing to save.
func save(folder := "") -> String:
	if samples.size() < 2: return ""
	if folder == "": folder = OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS).path_join("Pulse Ride")
	DirAccess.make_dir_recursive_absolute(folder)
	var path := folder.path_join("British Coast %s %s.fit" % [sport.to_lower(), Time.get_datetime_string_from_system().replace("T", " ").replace(":", ".")])
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null: return ""
	f.store_buffer(Fit.encode(samples, moving, climbed, sport, calories()))
	return path
