// Real London buildings. A wall is only a few triangles; its windows are worked out here from the bay and floor
// each spot is in. The same sums as src/ui/world/ultra/city.ts in the web app.
shader_type spatial;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
varying vec3 wp;
varying flat vec2 what; // wall style (-1 roof, 0 stone, 1 brick, 2 concrete, 3 glass, 4 plain, 5 gothic), and a number per building

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	what = UV2;
}

float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }

void fragment() {
	vec3 c = pow(COLOR.rgb, vec3(2.2));
	float n = texture(noise_t, vec2((wp.x + wp.z) / 9.0, wp.y / 13.0)).g;
	float fine = texture(noise_t, vec2((wp.x - wp.z) / 1.7, wp.y / 1.3)).g;
	float streak = texture(noise_t, vec2((wp.x + wp.z) / 2.3, wp.y / 60.0)).b;
	float st = floor(what.x + 0.5);
	vec2 id = floor(UV), f = fract(UV), w = fwidth(UV) * 0.75;
	float near = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
	float pane = 0.0, shine = 0.0;
	if (st < -0.5) {
		c *= 0.72 + 0.35 * texture(noise_t, wp.xz / 14.0).g + 0.2 * texture(noise_t, wp.xz / 1.9).g;
	} else {
		vec4 q = vec4(0.27, 0.73, 0.2, 0.78);
		vec3 frame = c * 1.12;
		vec3 glassy = vec3(0.045, 0.06, 0.075);
		float has = 1.0;
		if (st == 1.0) {
			q = vec4(0.3, 0.7, 0.24, 0.74);
			vec2 b = vec2(wp.x + wp.z, wp.y) * vec2(4.4, 13.3);
			b.x += mod(floor(b.y), 2.0) * 0.5;
			vec2 g = fract(b);
			c *= mix(1.0, (0.78 + 0.4 * hash2(floor(b))) * (0.62 + 0.38 * step(0.07, g.x) * step(0.13, g.y)), smoothstep(26.0, 7.0, length(VERTEX)));
			frame = vec3(0.62, 0.6, 0.55);
		} else if (st == 2.0) {
			q = vec4(0.05, 0.95, 0.30, 0.80);
		} else if (st == 3.0) {
			q = vec4(0.05, 0.95, 0.05, 0.95);
			glassy = c * mix(0.32, 0.55, hash2(id + what.y));
		} else if (st == 4.0) {
			has = 0.0;
		} else if (st == 5.0) {
			q = vec4(0.30, 0.70, 0.12, 0.80);
			frame = c * 0.75;
			c *= mix(1.0, 0.72 + 0.5 * smoothstep(0.0, 0.16, abs(f.x - 0.02)) * smoothstep(0.0, 0.05, f.y), near);
			c *= 1.0 - 0.15 * band(f.x, 0.42, 0.58, w.x + 0.03) * near;
		}
		float win = band(f.x, q.x, q.y, w.x + 0.01) * band(f.y, q.z, q.w, w.y + 0.01) * has;
		float rim = band(f.x, q.x - 0.05, q.y + 0.05, w.x + 0.01) * band(f.y, q.z - 0.05, q.w + 0.05, w.y + 0.01) * has;
		float cover = (q.y - q.x) * (q.w - q.z) * has; // how much of the wall is window, for when they are too small to see
		float bars = st < 1.5 ? max(band(f.x, 0.485, 0.515, w.x), band(f.y, 0.475, 0.505, w.y)) : st == 2.0 ? band(fract(f.x * 2.0), 0.96, 1.0, w.x) : 0.0;
		c *= (0.76 + 0.24 * n + 0.18 * fine) * (1.0 - 0.28 * smoothstep(0.45, 0.8, streak));
		if (st < 2.5) c *= 1.0 - 0.22 * near * band(f.y, 0.0, 0.05, w.y + 0.01); // a ledge at each floor
		c = mix(c, frame, (rim - win) * near);
		pane = mix(cover, win * (1.0 - 0.75 * bars), near);
		shine = st == 3.0 ? 1.0 : 0.55;
		c = mix(c, glassy, pane);
	}
	ALBEDO = c;
	ROUGHNESS = mix(0.85, 0.08, pane);
	METALLIC = pane * shine * 0.75;
	SPECULAR = 0.4;
}
