// The Thames: silty green-brown water, wind ripples, and a slow swell of light and dark.
shader_type spatial;
uniform sampler2D waves_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform float swell = 0.32;
varying vec3 wp;

void vertex() { wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }

void fragment() {
	float dist = length(VERTEX);
	vec2 q = wp.xz;
	vec2 n = (texture(waves_n, q / 3.1 + vec2(0.030, 0.021) * TIME).xy - 0.5) * 0.55 * (1.0 - smoothstep(25.0, 160.0, dist))
		+ (texture(waves_n, q.yx / 9.0 + vec2(0.016, -0.011) * TIME).yx - 0.5) * 0.7 * (1.0 - smoothstep(120.0, 700.0, dist) * 0.7)
		+ (texture(waves_n, q / 41.0 + vec2(-0.004, 0.006) * TIME).xy - 0.5) * 0.45;
	n *= 0.42 * (0.55 + swell);
	float slick = texture(noise_t, q / vec2(90.0, 60.0) + vec2(0.002, 0.001) * TIME).r;
	n *= mix(0.45, 1.15, smoothstep(0.35, 0.65, slick));
	vec3 nw = normalize(vec3(n.x, 1.0, -n.y));
	ALBEDO = mix(vec3(0.052, 0.058, 0.036), vec3(0.082, 0.080, 0.050), texture(noise_t, q / 330.0).g);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
	ROUGHNESS = mix(0.05, 0.22, smoothstep(30.0, 1200.0, dist));
	SPECULAR = 0.5;
}
