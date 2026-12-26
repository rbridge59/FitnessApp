shader_type spatial;
render_mode cull_disabled;
varying vec3 c;
void vertex() {
	float f = sin(TIME * 7.0 + INSTANCE_CUSTOM.x * 40.0) * smoothstep(-0.2, 0.5, sin(TIME * 0.6 + INSTANCE_CUSTOM.x * 20.0));
	VERTEX.y += COLOR.r * (0.10 + 0.32 * f) * COLOR.r;
	c = COLOR.r > 0.9 ? vec3(0.08) : mix(vec3(0.85), vec3(0.50, 0.53, 0.57), smoothstep(0.1, 0.4, COLOR.r));
}
void fragment() { ALBEDO = c; ROUGHNESS = 0.7; }
