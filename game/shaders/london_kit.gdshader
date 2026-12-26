// Stone, concrete, streets and grass along the Thames, matched to the web app's (props.ts and london.ts).
shader_type spatial;
render_mode cull_disabled;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform int kind = 0; // 0 street, 1 lawn, 2 granite river wall, 3 concrete, 4 gothic stone, 5 other
varying vec3 wp;
varying vec3 wn;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float tex(vec2 p) { return texture(noise_t, p).g; }

void fragment() {
	vec3 c = pow(COLOR.rgb, vec3(2.2));
	float rough = 0.9;
	if (kind == 0) {
		c = mix(vec3(0.17, 0.165, 0.155), vec3(0.30, 0.285, 0.26), tex(wp.xz / 41.0)) * (0.7 + 0.5 * tex(wp.xz / 3.3));
	} else if (kind == 1) {
		c = mix(vec3(0.060, 0.115, 0.022), vec3(0.11, 0.17, 0.038), tex(wp.xz / 27.0)) * (0.65 + 0.6 * tex(wp.xz / 2.7));
		rough = 1.0;
	} else if (kind == 2) {
		vec2 p = vec2(dot(wp.xz, normalize(vec2(-wn.z, wn.x) + 1e-4)), wp.y) / vec2(1.25, 0.58);
		if (abs(wn.y) > 0.5) p = wp.xz / 1.25;
		p.x += mod(floor(p.y), 2.0) * 0.5;
		vec2 f = fract(p), id = floor(p);
		float near = smoothstep(120.0, 25.0, length(VERTEX));
		float gap = smoothstep(0.0, 0.035, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.06, min(f.y, 1.0 - f.y));
		float h = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5), n = tex(p / 3.0);
		float tide = wp.y + (tex(wp.xz / 7.0) - 0.5) * 0.9;
		c = mix(vec3(0.34, 0.325, 0.30), vec3(0.47, 0.45, 0.41), mix(0.5, h, near)) * (0.7 + 0.55 * n) * mix(1.0, 0.5 + 0.5 * gap, near);
		c = mix(vec3(0.045, 0.06, 0.02) * (0.6 + 0.9 * n), c, smoothstep(0.5, 1.5, tide)); // weed up to the tide line
		c *= mix(0.62, 1.0, smoothstep(1.4, 2.6, tide));
	} else if (kind == 3) {
		float n = tex(vec2((wp.x + wp.z) / 6.0, wp.y / 8.0)), s = texture(noise_t, vec2((wp.x + wp.z) / 2.0, wp.y / 40.0)).b;
		c *= (0.78 + 0.34 * n) * (1.0 - 0.3 * smoothstep(0.45, 0.8, s));
		if (abs(wn.y) < 0.5) c *= 0.86 + 0.14 * smoothstep(0.0, 0.05, abs(fract(wp.y / 0.9) - 0.5));
		c = mix(vec3(0.045, 0.06, 0.02) * (0.6 + 0.9 * n), c, smoothstep(0.3, 1.5, wp.y + n - 0.5));
	} else if (kind == 4) {
		c *= 0.72 + 0.4 * tex(vec2((wp.x + wp.z) / 5.0, wp.y / 7.0));
		if (abs(wn.y) < 0.5) {
			vec2 f = fract(vec2((wp.x + wp.z) * 0.6, wp.y / 4.2));
			c *= 1.0 - 0.65 * step(0.3, f.x) * step(f.x, 0.7) * step(0.25, f.y) * step(f.y, 0.75);
		}
	} else {
		c *= 0.7 + 0.5 * tex(vec2((wp.x + wp.z) / 3.0, wp.y / 1.7));
	}
	ALBEDO = c;
	ROUGHNESS = rough;
	SPECULAR = 0.3;
}
