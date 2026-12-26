class_name Workout
## A list of timed steps, each with a target power (ride), speed (run), or split and stroke rate (row).

var id := ""
var name := ""
var plan := ""
var steps: Array = []
var time := 0.0
var length := 0.0


func _init(d: Dictionary) -> void:
	id = d.id
	name = d.name
	plan = d.plan if d.get("plan") is String else ""
	steps = d.steps
	for s: Dictionary in steps: length += s.seconds


func done() -> bool: return time >= length


## {index, step, left, next, target}: target is watts, km/h or seconds per 500 m. Empty once finished.
func now() -> Dictionary:
	var t := time
	for i in steps.size():
		var s: Dictionary = steps[i]
		if t < s.seconds:
			var target: float = s.get("watts", s.get("kmh", s.get("split", 0.0)))
			if s.has("wattsEnd"): target = lerpf(target, s.wattsEnd, t / s.seconds)
			return {index = i, step = s, left = s.seconds - t, target = target, next = steps[i + 1] if i + 1 < steps.size() else {}}
		t -= s.seconds
	return {}


static func target_text(s: Dictionary) -> String:
	if s.has("watts"): return "%d W" % roundi((s.watts + s.get("wattsEnd", s.watts)) / 2.0)
	if s.has("kmh"): return "%.1f km/h" % s.kmh
	if s.has("split"): return "%s /500 m at %d" % [split_text(s.split), s.spm]
	return ""


static func split_text(s: float) -> String: return "%d:%02d" % [roundi(s) / 60, roundi(s) % 60]


## How hard a step is, for drawing the workout as bars.
static func effort(s: Dictionary) -> float:
	return Physics.row_watts(500.0 / s.split) if s.has("split") else s.get("watts", s.get("kmh", 0.0))
