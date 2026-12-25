// Distant hills beyond the detailed map: patchwork fields and woods from noise.
shader_type spatial;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
varying vec3 wp;
void vertex() { wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	vec2 q = wp.xz + (texture(noise_t, wp.xz / 1900.0).rg - 0.5) * 380.0;
	vec2 c = floor(q / 230.0);
	vec3 r = fract(sin(vec3(dot(c, vec2(12.9, 78.2)), dot(c, vec2(39.3, 11.1)), dot(c, vec2(73.1, 52.2)))) * 43758.5);
	vec3 col = mix(vec3(0.105, 0.145, 0.035), vec3(0.17, 0.19, 0.06), r.x);
	col = mix(col, vec3(0.38, 0.30, 0.12), step(0.84, r.y));
	vec2 e = abs(fract(q / 230.0) - 0.5);
	col = mix(col, vec3(0.03, 0.045, 0.015), smoothstep(0.47, 0.485, max(e.x, e.y)));
	col = mix(col, vec3(0.03, 0.045, 0.016), smoothstep(0.55, 0.60, texture(noise_t, wp.xz / 2600.0).b));
	ALBEDO = col;
	ROUGHNESS = 1.0;
	SPECULAR = 0.1;
}
