shader_type spatial;
render_mode cull_disabled;
#include "land.gdshaderinc"
uniform sampler2D waves_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D foam_t : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform float swell = 0.32;
varying vec3 wp;
varying float deep;

float sea_depth(vec2 xz) {
	vec2 uv = map_uv(xz);
	return on_map(uv) ? -textureLod(height_map, uv, 0.0).r : 40.0;
}

vec3 wave(vec2 p, vec2 dir, float len, float amp, float t) {
	float k = TAU / len, f = k * (dot(dir, p) - sqrt(9.8 / k) * t);
	return vec3(dir.x * amp * cos(f), amp * sin(f), dir.y * amp * cos(f));
}

void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	deep = sea_depth(w.xz);
	float a = swell * smoothstep(0.0, 6.0, deep) * (1.0 - smoothstep(500.0, 1600.0, length(w - CAMERA_POSITION_WORLD)));
	vec3 o = wave(w.xz, normalize(vec2(0.25, -1.0)), 34.0, 0.50, TIME) + wave(w.xz, normalize(vec2(-0.3, -1.0)), 19.0, 0.30, TIME) + wave(w.xz, normalize(vec2(0.7, -0.6)), 11.0, 0.16, TIME);
	w += o * a;
	wp = w;
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;
	NORMAL = vec3(0.0, 1.0, 0.0);
}

void fragment() {
	float depth = sea_depth(wp.xz);
	if (depth < -1.2) discard;
	float dist = length(VERTEX);
	float river = smoothstep(-40.0, -160.0, wp.z); // sheltered water inland is calmer
	vec2 q = wp.xz;
	vec2 n = (texture(waves_n, q / 6.0 + vec2(0.01, 0.045) * TIME).xy - 0.5) * 0.9 * (1.0 - smoothstep(60.0, 500.0, dist))
		+ (texture(waves_n, q.yx / 23.0 + vec2(0.021, -0.008) * TIME).yx - 0.5) * 1.2 * (1.0 - smoothstep(500.0, 3000.0, dist) * 0.6)
		+ (texture(waves_n, q / 97.0 + vec2(-0.003, 0.009) * TIME).xy - 0.5) * 0.9;
	n *= mix(1.0, 0.35, river) * smoothstep(-0.3, 1.5, depth) * 0.55;
	vec3 nw = normalize(vec3(n.x, 1.0, -n.y));
	vec3 patchy = texture(noise_t, q / 900.0).rgb;
	// Sandy green shallows, milky near the chalk, blue-green further out.
	vec3 c = mix(vec3(0.20, 0.31, 0.27), vec3(0.055, 0.19, 0.20), smoothstep(0.2, 3.5, depth));
	c = mix(c, vec3(0.012, 0.075, 0.105), smoothstep(3.0, 24.0, depth + (patchy.r - 0.5) * 10.0));
	c = mix(c, vec3(0.085, 0.10, 0.065), river * 0.8);
	// Breakers roll in along the depth contours, then drain back.
	float chop = texture(noise_t, q / 31.0).r;
	float wash = texture(foam_t, q / 5.5 + n * 0.12 + vec2(0.0, 0.01) * TIME).r;
	float wash2 = texture(foam_t, q.yx / 13.0 - vec2(0.006, 0.01) * TIME).r;
	float s = depth * 0.95 + (chop - 0.5) * 2.4 + TIME * 0.20;
	float crest = pow(1.0 - fract(s), 5.0) * smoothstep(4.2, 1.0, depth) * smoothstep(0.30, 0.55, texture(noise_t, q / 77.0 + 0.004 * TIME).g + 0.1);
	float lace = smoothstep(2.0, 0.0, depth) * 0.75;
	float edge = smoothstep(0.35, 0.05, depth + 0.16 * sin(TIME * 0.5 + chop * 9.0));
	float f = clamp(crest * (0.55 + wash) + lace * smoothstep(0.35, 0.85, wash * 0.7 + wash2 * 0.5) + edge * 0.6, 0.0, 1.0) * (1.0 - river);
	f += smoothstep(0.74, 0.84, texture(noise_t, q / vec2(26.0, 11.0) + vec2(0.01, 0.03) * TIME).r) * wash * wash * smoothstep(4.0, 12.0, depth) * 0.45 * (1.0 - smoothstep(300.0, 1500.0, dist)); // white horses
	ALBEDO = mix(c, vec3(0.86, 0.89, 0.88), f);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
	ROUGHNESS = mix(mix(0.07, 0.24, smoothstep(50.0, 2500.0, dist)), 0.85, f);
	SPECULAR = 0.5;
}
