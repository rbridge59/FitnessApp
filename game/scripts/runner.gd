class_name Runner
extends Athlete
## Walks or runs. The foot on the ground moves back at exactly the ground's speed, so it never slides.

var phase := 0.0 ## 0..1; the right foot lands at 0 and the left at 0.5


## Strides (two steps) a minute at a given speed, the same as the web app.
static func stride_rate(speed: float) -> float:
	var kmh := speed * 3.6
	return 0.0 if kmh < 0.5 else 50.0 + kmh * 2.0 if kmh < 7 else 78.0 + (kmh - 7.0) * 1.5


## slope: rise over run of the road, so feet land on it.
func animate(dt: float, speed: float, slope := 0.0) -> void:
	var rate := stride_rate(speed) / 60.0
	phase = fposmod(phase + rate * dt, 1.0)
	if rate == 0.0:
		_stand()
		return
	var run := smoothstep(1.9, 2.4, speed)
	var down := lerpf(0.62, lerpf(0.38, 0.27, clampf((speed - 2.4) / 3.0, 0, 1)), run) # share of the stride each foot is on the ground
	var half := speed / rate * down * 0.5
	var beat := cos(TAU * 2.0 * (phase - down * 0.5))
	var hips := Vector3(0.012 * cos(TAU * (phase - down * 0.5)) * (1.0 - 0.5 * run), joints.pelvis.y - lerpf(0.030, 0.062, run) + beat * lerpf(0.014, -0.034, run), 0.0)
	var lean := lerpf(0.02, 0.10, run) + slope * 0.5
	var swing := cos(TAU * phase)
	spine(hips, [lean + 0.03 * run, lean, lean + 0.02, lean * 0.5 + 0.04, 0.03], swing * lerpf(0.05, 0.13, run), -swing * lerpf(0.06, 0.09, run))
	for side: String in ["R", "L"]:
		var x := 1.0 if side == "R" else -1.0
		var p := phase if side == "R" else fposmod(phase + 0.5, 1.0)
		_leg(side, x, p, down, half, run, slope)
		_arm(side, x, -cos(TAU * p), run)


func _leg(side: String, x: float, p: float, down: float, half: float, run: float, slope: float) -> void:
	var foot := "foot." + side
	var ankle: Vector3 = joints[foot]
	var ball: Vector3 = Vector3(joints["ball." + side].x, 0, joints["ball." + side].z) - ankle
	var heel := Vector3(0, -ankle.y, 0.055)
	var tip: float # heel up is positive
	var z: float
	var lift := 0.0
	var off := lerpf(0.75, 0.95, run)
	var land := lerpf(-0.30, -0.10, run)
	if p < down:
		var u := p / down
		z = lerpf(-half, half, u)
		tip = lerpf(land, 0.0, smoothstep(0.0, 0.18, u)) + off * smoothstep(0.5, 1.0, u) * lerpf(0.8, 1.0, u)
	else:
		var u := (p - down) / (1.0 - down)
		# Leaves and lands moving at the ground's speed, sweeping forward in between.
		var m := 2.0 * half * (1.0 - down) / down
		var h := u * u * (3.0 - 2.0 * u)
		z = lerpf(half, -half, h) + m * (u * (1.0 - u) * (1.0 - u) - u * u * (1.0 - u)) * 0.6
		lift = pow(sin(PI * pow(u, 0.72)), 1.4) * lerpf(0.05, 0.24 + half * 0.25, run)
		tip = lerpf(off, land, smoothstep(0.25, 0.95, u)) + sin(PI * minf(u * 1.6, 1.0)) * lerpf(0.1, 0.45, run)
	var turn := Basis(Vector3.RIGHT, -tip)
	var low := minf((turn * ball).y, (turn * heel).y)
	# Follow the ball of the foot, which is what stays put while the heel lifts.
	var at := Vector3(lerpf(0.085, 0.055, run) * x, 0, z - ball.z * 0.55)
	at = Vector3(at.x, lift - low + (-z) * slope, at.z + (ball - turn * ball).z * smoothstep(0.0, 0.4, tip))
	limb("thigh." + side, "shin." + side, foot, follow("pelvis", "thigh." + side), at, Vector3(0.04 * x, 0.1, -1))
	place(foot, turn, follow("shin." + side, foot))


func _arm(side: String, x: float, swing: float, run: float) -> void:
	var a := swing * lerpf(0.30, 0.52, run) - 0.16 * run # forward is positive
	var bend := lerpf(0.30, 1.38, run) + swing * lerpf(0.10, 0.16, run)
	var start := follow("chest", "upperarm." + side)
	var elbow := start + Vector3(lerpf(0.07, 0.10, run) * x, -0.25 * cos(a), -0.25 * sin(a))
	var wrist := elbow + Vector3(lerpf(0.0, -0.085, run) * x, -0.25 * cos(a + bend), -0.25 * sin(a + bend))
	limb("upperarm." + side, "forearm." + side, "hand." + side, start, wrist, Vector3(0.30 * x, -0.1, 1))
	hand(side, wrist - elbow + Vector3(-0.03 * x, 0, 0), Vector3(-0.15 * x, 0.9, -0.5).lerp(Vector3(0, 0, -1), 1.0 - run))


func _stand() -> void:
	spine(joints.pelvis - Vector3(0, 0.012, 0), [0.02, 0.02, 0.02, 0.04, 0.02])
	for side: String in ["R", "L"]:
		var x := 1.0 if side == "R" else -1.0
		limb("thigh." + side, "shin." + side, "foot." + side, follow("pelvis", "thigh." + side), Vector3(0.10 * x, joints["foot." + side].y, 0.02), Vector3(0.05 * x, 0, -1))
		place("foot." + side, Basis.IDENTITY, follow("shin." + side, "foot." + side))
		_arm(side, x, 0.0, 0.0)
