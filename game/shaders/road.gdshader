shader_type spatial;
uniform sampler2D asphalt_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D asphalt_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform float half_width = 3.5;
uniform float wetness = 0.0;

float line(float x, float at, float w) { float a = fwidth(x) * 0.7; return 1.0 - smoothstep(w - a, w + a, abs(x - at)); }

void fragment() {
	// UV.x is metres left of the centre line, UV.y metres along the route.
	vec2 p = UV;
	vec3 big = texture(noise_t, p / vec2(9.0, 37.0)).rgb;
	vec3 fine = texture(noise_t, p / 1.7).rgb;
	vec3 c = mix(texture(asphalt_t, p / 1.9).rgb, texture(asphalt_t, p.yx / 7.3).rgb, 0.35) * 1.45;
	c *= 0.80 + 0.42 * big.r;
	// Smoother, darker tyre tracks and the odd resurfaced patch.
	float track = exp(-pow((abs(abs(p.x) - 1.75) - 0.72) / 0.28, 2.0));
	c *= 1.0 - 0.14 * track;
	float patch_ = step(0.90, fract(sin(floor(p.y / 13.0) * 91.7 + step(0.0, p.x) * 17.0) * 4375.5)) * step(0.35, abs(p.x)) * step(abs(p.x), 2.6);
	c *= 1.0 - 0.28 * patch_;
	float wear = smoothstep(0.30, 0.62, fine.r * 0.6 + big.g * 0.4 + 0.12);
	float dash = step(fract(p.y / 9.0), 0.44);
	float paint = line(p.x, 0.0, 0.05) * dash;
	paint = max(paint, line(abs(p.x), half_width - 0.28, 0.05));
	c = mix(c, vec3(0.66, 0.66, 0.62), paint * wear * 0.9);
	// Grit and grass creep in at the edge.
	float edge = smoothstep(half_width - 0.30, half_width, abs(p.x) + (fine.g - 0.5) * 0.4);
	c = mix(c, vec3(0.17, 0.15, 0.09) * (0.6 + fine.b), edge * 0.8);
	ALBEDO = c;
	NORMAL_MAP = texture(asphalt_n, p / 1.9).rgb;
	NORMAL_MAP_DEPTH = 0.7 * (1.0 - smoothstep(8.0, 50.0, length(VERTEX)));
	TANGENT = normalize((VIEW_MATRIX * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
	BINORMAL = normalize(cross(NORMAL, TANGENT));
	ROUGHNESS = mix(0.80 - 0.10 * track, 0.18, wetness * smoothstep(0.4, 0.6, big.b));
	SPECULAR = 0.4;
}
