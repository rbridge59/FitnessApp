// Grass that follows the camera: each tuft wraps round a square patch and stands on the height map.
shader_type spatial;
render_mode cull_disabled, shadows_disabled;
#include "land.gdshaderinc"
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform float patch_size = 60.0;
uniform float near_fade = 0.0;
uniform float blade = 1.0;
varying vec3 tone;
varying float tip;

void vertex() {
	vec2 cam = CAMERA_POSITION_WORLD.xz;
	vec2 base = MODEL_MATRIX[3].xz;
	vec2 at = base + round((cam - base) / patch_size) * patch_size;
	vec2 uv = map_uv(at);
	vec4 m = textureLod(mask_map, uv, 0.0);
	vec3 r = textureLod(noise_t, at / 19.0, 0.0).rgb;
	float dist = length(at - cam);
	float keep = step(0.45, m.b) * (1.0 - smoothstep(patch_size * 0.36, patch_size * 0.5, dist)) * smoothstep(near_fade * 0.75, near_fade + 0.01, dist);
	float tall = mix(0.10, 0.52, m.a) * (0.6 + 0.9 * r.r) * blade;
	float size = keep * tall;
	tip = VERTEX.y;
	vec3 v = (mat3(MODEL_MATRIX) * vec3(VERTEX.x * (0.5 + tall * 1.3), 0.0, VERTEX.z * (0.5 + tall * 1.3)));
	float h = textureLod(height_map, uv, 0.0).r;
	float gust = textureLod(noise_t, at / 60.0 + vec2(TIME * 0.05, TIME * 0.02), 0.0).g;
	vec2 bend = vec2(0.9, 0.35) * (gust - 0.25) * tip * tip * 0.75 + vec2(sin(TIME * 3.0 + at.x * 3.0), cos(TIME * 2.6 + at.y * 3.0)) * 0.05 * tip;
	vec3 w = vec3(at.x + v.x * keep + bend.x * size, h - 0.03 + VERTEX.y * size, at.y + v.z * keep + bend.y * size);
	if (keep < 0.02) w = vec3(at.x, h - 5.0, at.y);
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;
	NORMAL = normalize((inverse(MODEL_MATRIX) * vec4(bend.x * 0.4, 1.0, bend.y * 0.4, 0.0)).xyz);
	tone = ground_tint(uv) * (0.85 + 0.5 * r.g);
	tone = mix(tone, vec3(0.21, 0.17, 0.06), smoothstep(0.55, 0.8, r.b) * m.a * 0.6);
	if (INSTANCE_CUSTOM.x > 0.985 && VERTEX.y > 0.0) tone = mix(tone, INSTANCE_CUSTOM.y > 0.5 ? vec3(0.85, 0.72, 0.08) : vec3(0.82, 0.55, 0.72), smoothstep(0.7, 0.9, tip));
}

void fragment() {
	ALBEDO = tone * mix(0.45, 1.45, tip);
	if (!FRONT_FACING) NORMAL = -NORMAL;
	ROUGHNESS = 0.75;
	SPECULAR = 0.2;
	BACKLIGHT = tone * 0.5 * tip;
}
