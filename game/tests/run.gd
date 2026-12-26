extends SceneTree
## godot --headless --path game --script tests/run.gd
var failed := 0

func check(what: String, ok: bool, got: Variant = "") -> void:
	print("  ok   " if ok else "  FAIL ", what, "" if ok else "  got: " + str(got))
	if not ok: failed += 1


func _initialize() -> void:
	await process_frame
	var r := Route.new()
	check("route length", absf(r.length - 8425.7) < 1, r.length)
	check("loop joins up", r.at(0).distance_to(r.at(r.length - 0.01)) < 0.1)
	var steep := 0.0
	var jump := 0.0
	var i := 0.0
	while i < r.length:
		steep = maxf(steep, absf(r.grade(i)))
		jump = maxf(jump, r.at(i).distance_to(r.at(i + 1.0)))
		i += 1.0
	check("gradients are sensible", steep > 6 and steep < 8.5, steep)
	check("no jumps in the road", jump < 1.1, jump)
	check("places", r.place(600) == "Sea front" and r.place(8400) == "Village" and r.place(10) == "Village" and r.place(2000) == "Chalk cliffs")
	# Reference speeds from src/sim/physics.ts steadySpeed(power, grade, 75 + 9 kg)
	for c: Array in [[200, 0, 9.51136], [250, 5, 5.05542], [150, -2, 11.55391], [100, 7, 1.62997]]:
		var v := 5.0
		for k in 20000: v = Physics.step(v, c[0], c[1], 0.05, 84.0)
		check("%d W at %.0f%%" % [c[0], c[1]], absf(v - c[2]) < 0.01, [v, c[2]])
	check("middle gear is neutral", is_equal_approx(Physics.gear_factor(12), 1.0))
	check("hard gear adds load, keeps slope", Physics.trainer_load(4.0, 20).crr > Physics.trainer_load(4.0, 12).crr and Physics.trainer_load(4.0, 20).grade == 4.0)

	# The real helper program, with pretend devices
	var d := Devices.new()
	d.fake = true
	root.add_child(d)
	var shifts := []
	d.shifted.connect(func(s: int) -> void: shifts.append(s))
	d.search()
	await create_timer(1.5).timeout
	check("finds devices", d.known.size() == 5, d.known)
	for id: String in d.known: d.connect_to(id)
	for id: String in d.known: d.connect_to(id) # asking twice must not leave it stuck on Connecting
	for k in 50:
		await create_timer(0.1).timeout
		if d.belt > 0 and d.has("trainer") and d.has("hr") and d.has("controller") and d.heart_rate > 0 and d.cadence > 0: break
	check("connects", d.has("trainer") and d.has("hr") and d.has("controller"), d.known)
	check("reads power and heart rate", d.power > 150 and d.cadence == 88 and d.heart_rate > 120, [d.power, d.cadence, d.heart_rate])
	check("reads the treadmill", d.has("treadmill") and absf(d.belt - 10.0) < 0.5, d.belt)
	var run := Ride.new()
	run.route = r
	run.devices = d
	run.sport = "Run"
	root.add_child(run)
	run.start()
	run.distance = 1400
	for k in 40: run.advance(0.1)
	check("runs at the belt's speed", absf(run.speed * 3.6 - d.belt) < 0.3, [run.speed * 3.6, d.belt])
	await create_timer(1.2).timeout
	check("leaves the incline alone unless asked", d._incline == -1.0 and d.belt_incline == 0.0, d.belt_incline)
	run.follow_hills = true
	run.difficulty = 1.0
	for k in 40: run.advance(0.1)
	await create_timer(1.5).timeout
	check("tilts half a percent at a time", d.belt_incline > 0.0 and d.belt_incline <= 1.0, d.belt_incline)
	d.level()
	await create_timer(1.5).timeout
	check("goes flat again", d.belt_incline == 0.0, d.belt_incline)
	run.demo = true
	run.demo_kmh = 12.0
	for k in 1200: run.advance(0.5)
	for k in run.samples.size(): run.samples[k].t = 1798200000 + k
	check("a run records pace, not power", run.samples.size() > 500 and run.samples[-1].power == null and absf(run.samples[-1].v - 3.333) < 0.01)
	print("FIT ", run.save("/tmp/pulse-test" if OS.get_name() != "Windows" else "user://test"))
	var walker := Runner.new(Color.RED, Color.BLUE, Color.WHITE)
	for v: float in [1.3, 3.0, 4.5]: check("the foot on the ground stays put at %.1f m/s" % v, _slip(walker, v) < 0.02, _slip(walker, v))
	walker.free()
	var ride := Ride.new()
	ride.route = r
	ride.devices = d
	ride.difficulty = 1.0
	root.add_child(ride)
	ride.start()
	ride.distance = 1400
	ride.speed = 5
	ride.advance(0.6)
	await create_timer(1.2).timeout
	var want := roundi(snappedf(r.grade(1400), 0.1) * 100)
	var b := d.last_sent
	check("trainer is told the slope", b.size() == 7 and int(b[0]) == 0x11 and absi(int(b[3]) + int(b[4]) * 256 - want) <= 20, [b, want])
	for k in 150: if shifts.is_empty(): await create_timer(0.1).timeout
	check("gear button shifts up", shifts.size() >= 1 and shifts[0] == 1, shifts)

	# A whole lap, then the ride file
	ride.reset()
	ride.demo = true
	ride.demo_watts = 220
	ride.start()
	var laps := []
	ride.lap.connect(func(n: int, s: float) -> void: laps.append(s))
	for k in 60000:
		ride.advance(1.0 / 30.0)
		if laps: break
	check("a lap at 220 W takes 14 to 18 minutes", laps.size() == 1 and laps[0] > 840 and laps[0] < 1080, laps)
	check("climbing adds up", absf(ride.climbed - r.ascent) < 4, [ride.climbed, r.ascent])
	for k in ride.samples.size(): ride.samples[k].t = 1798200000 + k # the loop above ran faster than real time
	var path := ride.save("/tmp/pulse-test" if OS.get_name() != "Windows" else "user://test")
	check("saves the ride", path != "")
	print("FIT ", path)
	d.queue_free()
	await create_timer(0.3).timeout
	print("all passed" if failed == 0 else "%d failed" % failed)
	quit(1 if failed else 0)


## How far a planted foot drifts over the road while it carries the runner's weight.
func _slip(r: Runner, v: float) -> float:
	var lo := 1e9
	var hi := -1e9
	var rate := Runner.stride_rate(v) / 60.0
	for k in 7:
		var p := 0.06 + k * 0.01
		r.phase = p
		r.animate(0.0, v)
		var z := r.follow("foot.R", "ball.R").z - p / rate * v # the road moves backwards (+z) under the runner
		lo = minf(lo, z)
		hi = maxf(hi, z)
	return hi - lo
