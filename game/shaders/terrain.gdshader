shader_type spatial;
render_mode diffuse_burley;
#include "land.gdshaderinc"
uniform sampler2D grass_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D grass_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D sand_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D shingle_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D shingle_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D chalk_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D chalk_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D soil_t : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
varying vec3 wp;
varying vec3 wn;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = NORMAL;
}

void fragment() {
	vec2 uv = map_uv(wp.xz);
	vec3 tint = ground_tint(uv);
	vec4 mask = texture(mask_map, uv);
	vec3 big = texture(noise_t, wp.xz / 140.0).rgb;
	vec3 mid = texture(noise_t, wp.xz / 23.0).rgb;
	float dist = length(VERTEX);
	// Turf and fields: detail around mid-grey, tinted by the ground colour map, blended at two sizes to hide the repeat.
	vec3 g = mix(texture(grass_t, wp.xz / 2.2).rgb, texture(grass_t, wp.zx / 9.7).rgb, 0.45);
	float gl = dot(g, vec3(0.333)) / 0.215;
	vec3 col = tint * vec3(0.86, 0.90, 0.90) * mix(gl, 1.0, smoothstep(30.0, 260.0, dist) * 0.7) * (0.80 + 0.40 * big.r) * (0.9 + 0.2 * mid.g);
	col = mix(col, col * vec3(1.18, 1.06, 0.75), smoothstep(0.52, 0.75, big.b) * 0.7);
	vec2 nt = (texture(grass_n, wp.xz / 2.2).xy - 0.5) * (1.0 - smoothstep(10.0, 60.0, dist));
	float rough = 0.95;
	// Beach: shingle high up, sand lower down, dark where the sea has just been.
	float beach = smoothstep(0.35, 0.65, mask.r + (mid.r - 0.5) * 0.5);
	float shingle = smoothstep(1.0, 2.0, wp.y + (mid.g - 0.5) * 2.5);
	vec3 sand = mix(texture(sand_t, wp.xz / 5.0).rgb * 0.95, texture(shingle_t, wp.xz / 2.6).rgb * 1.15, shingle) * (0.85 + 0.3 * big.g);
	float wet = 1.0 - smoothstep(0.15, 0.75, wp.y + (mid.b - 0.5) * 0.5);
	sand *= mix(1.0, 0.5, wet);
	col = mix(col, sand, beach);
	nt = mix(nt, (texture(shingle_n, wp.xz / 2.6).xy - 0.5) * shingle * (1.0 - smoothstep(10.0, 50.0, dist)), beach);
	rough = mix(rough, mix(0.9, 0.35, wet), beach);
	// Chalk on anything steep near the sea; bare earth on steep banks inland.
	float steep = smoothstep(0.80, 0.62, wn.y + (mid.r - 0.5) * 0.22);
	vec3 bw = pow(abs(wn), vec3(4.0)); bw /= bw.x + bw.z + 0.001;
	vec3 ch = texture(chalk_t, wp.zy * vec2(1.0, -1.0) / 19.0).rgb * bw.x + texture(chalk_t, wp.xy * vec2(1.0, -1.0) / 19.0).rgb * bw.z;
	vec3 chn = texture(chalk_n, wp.zy * vec2(1.0, -1.0) / 19.0).rgb * bw.x + texture(chalk_n, wp.xy * vec2(1.0, -1.0) / 19.0).rgb * bw.z;
	float foot = 1.0 - smoothstep(0.6, 4.0, wp.y + (mid.g - 0.5) * 3.0); // green weed at the waterline
	ch = pow(ch, vec3(1.35)) * vec3(0.74, 0.735, 0.72);
	float ledge = texture(noise_t, vec2((wp.x + wp.z) / 60.0, wp.y / 9.0)).r;
	ch *= 0.62 + 0.75 * ledge;
	ch = mix(ch * (0.85 + 0.3 * big.r), vec3(0.23, 0.25, 0.17), foot * 0.75);
	ch = mix(ch, tint * 0.9, smoothstep(0.60, 0.72, mid.b) * smoothstep(0.35, 0.6, wn.y) * 0.8);
	float chalky = steep * clamp(mask.g * 3.0 + smoothstep(0.55, 0.3, wn.y), 0.0, 1.0);
	col = mix(col, texture(soil_t, wp.xz / 3.0).rgb * vec3(0.55, 0.43, 0.30), steep * (1.0 - chalky) * 0.7);
	col = mix(col, ch, chalky);
	rough = mix(rough, 0.92, chalky);
	vec3 n = normalize(wn + vec3(nt.x, 0.0, -nt.y) * 0.9 * (1.0 - chalky));
	n = normalize(mix(n, normalize(wn + vec3((chn.x - 0.5) * wn.z, (chn.y - 0.5) * 1.0, -(chn.x - 0.5) * wn.x) * 1.6), chalky));
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = mix(0.15, 0.5, beach * wet);
}
