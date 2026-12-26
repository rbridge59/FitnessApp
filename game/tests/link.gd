extends SceneTree
## The link to the fitness app, against a real copy of its server. Started by link.sh. -- <app address> <code>
var failed := 0


func check(what: String, ok: bool, got: Variant = "") -> void:
	print("  ok   " if ok else "  FAIL ", what, "" if ok else "  got " + str(got))
	if not ok: failed += 1


func _initialize() -> void:
	await process_frame
	var a := OS.get_cmdline_user_args()
	check("refuses other addresses", AppLink.read_link("pulseride://play?app=http%3A%2F%2Fevil.com&code=x").is_empty() and AppLink.read_link("https://evil.com").is_empty() and not AppLink.safe_url("https://a.com/x") and not AppLink.safe_url("https://a.com@b.com"))
	check("allows https and home addresses", AppLink.safe_url("https://a.co.uk") and AppLink.safe_url("http://192.168.0.5:8080"))
	DirAccess.remove_absolute(AppLink.SAVE)
	var l := AppLink.new()
	root.add_child(l)
	var asked := []
	var sports := []
	var problems := []
	l.ask.connect(func(h: String) -> void: asked.append(h))
	l.arrived.connect(func(s: String) -> void: sports.append(s))
	l.problem.connect(func(t: String) -> void: problems.append(t))
	var second := Thread.new() # stands in for a second copy of the game
	second.start(AppLink.hand_over.bind("pulseride://play?app=https%3A%2F%2Fother.example&code=x"))
	while second.is_alive(): await process_frame
	check("a second copy hands its link over", second.wait_to_finish() and asked == ["other.example"], asked)
	l.refuse()
	asked.clear()
	var text := "pulseride://play?" + "app=%s&code=%s&sport=bike" % [a[0].uri_encode(), a[1]]
	l.open(text)
	check("asks before linking to a new address", asked.size() == 1 and not l.linked(), asked)
	await l.allow()
	check("links and signs in", l.linked() and l.name_ == "Test" and sports == ["Ride"], [l.name_, problems])
	check("brings in the profile", l.profile.get("riderKg") == 82.0 and l.profile.get("ftp") == 240.0, l.profile)
	var w := l.workout_for("Ride")
	check("brings in the chosen workout", w.get("id") == "wk-test" and l.workout_for("Run").is_empty(), l.workouts)
	l.open(text)
	await create_timer(1.0).timeout
	check("a used link doesn't work again", asked.size() == 1 and problems.size() == 1, problems)

	var ride := Ride.new()
	ride.route = Route.new()
	root.add_child(ride)
	ride.demo = true
	ride.workout = Workout.new(w)
	var steps := []
	ride.step.connect(func(t: String) -> void: steps.append(t))
	ride.start()
	for k in 1300: ride.advance(0.1)
	for k in ride.samples.size(): ride.samples[k].t = 1798200000 + k
	check("steps through the workout", steps == ["Warm up: 125 W", "Hard: 230 W", "Workout finished. Carry on, or press Esc to finish."] and ride.workout.done(), steps)
	var session := ride.session()
	var good := l.url
	l.url = "http://127.0.0.1:9"
	await l.save(session)
	check("keeps the session when offline", l.waiting() == 1)
	l.url = good
	await l.send_waiting()
	check("sends it when back online", l.waiting() == 0)
	await l.refresh()
	check("the plan shows it as done", l.workout_for("Ride").is_empty() and l.workouts[0].done, l.workouts)
	await l.unlink()
	check("unlinks", not l.linked())
	print("all passed" if failed == 0 else "%d failed" % failed)
	quit(1 if failed else 0)
