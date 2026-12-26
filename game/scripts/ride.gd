class_name Ride
extends Node
## One ride, run or row: moves along the route, tells the trainer or treadmill the slope, and records it all.
## A bike turns power into speed. On a treadmill the speed is simply the belt's, and on a rower it's the split.

signal lap(number: int, seconds: float)
signal step(text: String) ## the workout has moved on

var route: Route
var devices: Devices
var sport := "Ride" ## Ride, Run or Row
var riding := false
var workout: Workout
var hold_power := true ## the trainer holds a workout's power for you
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
	if workout: _follow_workout(dt)
	var was := distance
	var y := route.at(distance).y
	if sport == "Run": _run(dt)
	elif sport == "Row": _row(dt)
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


func _follow_workout(dt: float) -> void:
	if workout.done() or (workout.time > 0.0 and speed < 0.3 and power < 5.0): return # waits for you if you stop
	var before := workout.now()
	workout.time += dt
	var n := workout.now()
	if n.is_empty(): step.emit("Workout finished. Carry on, or press Esc to finish.")
	elif workout.time <= dt or n.index != before.index: step.emit("%s: %s" % [n.step.label, Workout.target_text(n.step)])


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


func _row(dt: float) -> void:
	if demo:
		power = move_toward(power, demo_watts, 120.0 * dt)
		cadence = 0.0 if power < 5 else 17.0 + power / 28.0
	else:
		power = devices.row_power
		cadence = devices.row_rate
	speed = move_toward(speed, Physics.row_speed(power) if demo else devices.row_speed, (0.9 if speed > 0.0 else 1.6) * dt)
	distance += speed * dt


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
	if riding and workout and not workout.done() and hold_power:
		devices.set_erg(roundi(workout.now().target))
		return
	# Downhills are halved again so the trainer keeps something to push against.
	devices.set_load(Physics.trainer_load(g * difficulty * (1.0 if g > 0 else 0.5), gear))


func _record() -> void:
	_smooth.append(power)
	if _smooth.size() > 3: _smooth.pop_front()
	if speed < 0.3 and samples.is_empty(): return
	var ll := route.lat_lon(distance)
	samples.append({t = int(Time.get_unix_time_from_system()), d = distance, v = speed, alt = route.at(distance).y, lat = ll.x, lon = ll.y, power = roundi(power) if sport != "Run" else null,
		cad = roundi(cadence) if cadence > 0 else null, hr = devices.heart_rate if devices and devices.heart_rate > 0 else null})


func shown_power() -> int:
	if _smooth.is_empty(): return roundi(power)
	return roundi(_smooth.reduce(func(a: float, b: float) -> float: return a + b, 0.0) / _smooth.size())


func average_power() -> int:
	if samples.is_empty() or sport == "Run": return 0
	return roundi(samples.reduce(func(a: float, s: Dictionary) -> float: return a + s.power, 0.0) / samples.size())


## Rough energy used. A row uses Concept2's formula. A run costs about 1 kcal per kg per km; on a bike 1 kJ at the pedals is about 1 kcal burned.
func calories() -> float:
	if sport == "Row": return (average_power() * 4.0 * 0.8604 + 300.0) / 3600.0 * samples.size()
	return rider_kg * distance / 1000.0 if sport == "Run" else average_power() * samples.size() / 1000.0


## The session for the fitness app's history, in the shape src/activity.ts uses. Empty if under a minute.
func session() -> Dictionary:
	if samples.size() < 60: return {}
	var t0: int = samples[0].t
	var secs: int = samples[-1].t - t0
	var col := func(k: String, places := 0.0) -> Variant:
		if samples.all(func(s: Dictionary) -> bool: return s[k] == null): return null
		return samples.map(func(s: Dictionary) -> Variant: return s[k] if s[k] == null or places == 0.0 else snappedf(s[k], places))
	var stat := func(k: String) -> Array:
		var v := samples.map(func(s: Dictionary) -> Variant: return s[k]).filter(func(x: Variant) -> bool: return x != null and x > 0)
		return [roundi(v.reduce(func(a: float, b: float) -> float: return a + b, 0.0) / v.size()), v.max()] if v else [null, null]
	var hr: Array = stat.call("hr")
	var w: Array = stat.call("power")
	var sum := {kind = {Ride = "bike", Run = "run", Row = "row"}[sport], name = "%s (%s)" % [workout.name, place()] if workout else place(), start = Time.get_datetime_string_from_unix_time(t0) + ".000Z",
		durationS = secs, distanceM = roundi(samples[-1].d), avgSpeedKmh = snappedf(samples[-1].d / maxf(secs, 1) * 3.6, 0.1), climbM = roundi(climbed), kcal = roundi(calories()),
		avgHr = hr[0], maxHr = hr[1], avgPower = w[0], maxPower = w[1]}
	if workout: sum.plannedId = workout.id
	for k: String in sum.keys(): if sum[k] == null: sum.erase(k)
	var stream := {t0 = t0 * 1000, t = samples.map(func(s: Dictionary) -> int: return s.t - t0), d = col.call("d", 0.1), v = col.call("v", 0.01), alt = col.call("alt", 0.1),
		lat = col.call("lat", 0.000001), lon = col.call("lon", 0.000001), p = col.call("power"), cad = col.call("cad"), hr = col.call("hr")}
	for k: String in stream.keys(): if stream[k] == null: stream.erase(k)
	var out := {summary = sum, stream = stream}
	if workout and workout.plan != "" and workout.time >= workout.length * 0.8: out.plan = workout.plan
	return out


func place() -> String: return "River Thames" if sport == "Row" else "British Coast"


## Saves to Documents/Pulse Ride and returns the path, or "" if there was nothing to save.
func save(folder := "") -> String:
	if samples.size() < 2: return ""
	if folder == "": folder = OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS).path_join("Pulse Ride")
	DirAccess.make_dir_recursive_absolute(folder)
	var path := folder.path_join("%s %s %s.fit" % [place(), sport.to_lower(), Time.get_datetime_string_from_system().replace("T", " ").replace(":", ".")])
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null: return ""
	f.store_buffer(Fit.encode(samples, moving, climbed, sport, calories()))
	return path
