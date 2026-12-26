// Marks a boat leaves on the water: two thin lines from the bow, churned water behind, and a pair of puddles a stroke.
shader_type spatial;
render_mode depth_draw_never, shadows_disabled;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform float speed = 0.0;
uniform float stroke = 0.0;
varying vec2 p;

void vertex() { p = VERTEX.xz; }

void fragment() {
	float back = p.y + 3.4, a = 0.0;
	float n = texture(noise_t, vec2(p.x * 0.35, p.y * 0.12 - TIME * speed * 0.12)).g;
	float arm = 0.14 + back * 0.085;
	a += smoothstep(0.05 + back * 0.006, 0.0, abs(abs(p.x) - arm)) * step(0.0, back) * exp(-back * 0.17) * smoothstep(0.3, 0.75, n) * 0.4;
	a += smoothstep(0.28 + back * 0.02, 0.0, abs(p.x)) * smoothstep(7.0, 8.2, back) * exp(-(back - 7.0) * 0.16) * smoothstep(0.35, 0.7, n) * 0.4;
	float run = max(3.0, speed * 2.5);
	for (int i = 0; i < 4; i++) {
		float age = fract(stroke - 0.4) + float(i);
		vec2 q = vec2(abs(p.x) - 2.35, p.y - 0.5 - age * run);
		float r = length(q), ring = 0.24 + age * 0.16, swirl = texture(noise_t, q * 0.5 + float(i) * 0.31).g;
		a += (smoothstep(0.09, 0.0, abs(r - ring)) * 0.8 + smoothstep(ring, 0.0, r) * smoothstep(0.42, 0.66, swirl) * 0.8) * exp(-age * 1.1) * 0.42 * smoothstep(0.25, 0.6, texture(noise_t, q * 0.9 + 0.2).r);
	}
	ALBEDO = vec3(0.72, 0.78, 0.78);
	ROUGHNESS = 0.6;
	ALPHA = clamp(a, 0.0, 0.8) * clamp(speed / 2.2, 0.0, 1.0) * smoothstep(29.0, 15.0, p.y);
}
