class_name Physics
## Power to speed, and virtual gears. Same sums as src/sim/physics.ts and src/sim/gears.ts in the web app.

const G := 9.81
const AIR := 1.225
const GEARS := 24
const MIDDLE_GEAR := 12

static func resistance(v: float, grade: float, kg: float, cda := 0.32, crr := 0.004) -> float:
	var a := atan(grade / 100.0)
	return kg * G * sin(a) + crr * kg * G * cos(a) + 0.5 * AIR * cda * v * absf(v)


static func step(v: float, watts: float, grade: float, dt: float, kg: float, cda := 0.32) -> float:
	return maxf(0.0, v + (watts / maxf(v, 1.0) - resistance(v, grade, kg, cda)) / (kg + 1.5) * dt)


static func gear_factor(gear: int) -> float:
	var g := clampi(gear, 1, GEARS)
	if g <= MIDDLE_GEAR: return exp(log(0.55) * (MIDDLE_GEAR - g) / (MIDDLE_GEAR - 1.0))
	return exp(log(1.8) * (g - MIDDLE_GEAR) / float(GEARS - MIDDLE_GEAR))


## Gears change the rolling and wind parts only, so the KICKR CLIMB still shows the true road angle.
static func trainer_load(grade: float, gear: int) -> Dictionary:
	var k := gear_factor(gear)
	var s := sin(atan(grade / 100.0))
	return {grade = grade, crr = clampf(k * 0.004 + (k - 1.0) * maxf(0.0, s), 0.0, 0.0255), cw = clampf(k * 0.51, 0.0, 2.55)}


## Rowing machines all use this: watts = 2.8 / pace³, with pace in seconds per metre.
static func row_watts(v: float) -> float: return 2.8 * v * v * v


static func row_speed(watts: float) -> float: return pow(maxf(0.0, watts) / 2.8, 1.0 / 3.0)
