shader_type sky;
uniform sampler2D noise_t : filter_linear_mipmap, repeat_enable;
uniform vec3 zenith : source_color = vec3(0.10, 0.27, 0.58);
uniform vec3 horizon : source_color = vec3(0.60, 0.74, 0.86);
uniform vec3 sun_tint : source_color = vec3(1.0, 0.93, 0.80);
uniform float cover = 0.46;
uniform float cloud_light = 1.0;

float puffs(vec2 p) {
	float a = textureLod(noise_t, p, 0.0).b * 0.50 + textureLod(noise_t, p * 2.7 + 0.3, 0.0).r * 0.30 + textureLod(noise_t, p * 7.9 - vec2(0.2, 0.0), 0.0).g * 0.20;
	return a;
}

void sky() {
	vec3 d = EYEDIR;
	float up = max(d.y, 0.0);
	vec3 sun = LIGHT0_ENABLED ? LIGHT0_DIRECTION : vec3(0.0, 1.0, 0.0);
	float to_sun = max(dot(d, sun), 0.0);
	vec3 c = mix(horizon, zenith, pow(smoothstep(0.0, 0.75, up), 0.55));
	c = mix(c, horizon * 1.12 * mix(vec3(1.0), sun_tint, 0.6), exp(-up * 11.0) * 0.7);
	c += sun_tint * (pow(to_sun, 7.0) * 0.12 + pow(to_sun, 90.0) * 0.35);
	if (!AT_CUBEMAP_PASS) c += sun_tint * smoothstep(0.99985, 0.99995, dot(d, sun)) * 40.0;
	if (d.y > 0.015) {
		vec2 drift = vec2(TIME * 0.00035, TIME * 0.0001);
		vec2 p = d.xz / (d.y + 0.14) * 0.085 + drift;
		// Heaped fair-weather cloud: compare thickness with a step towards the sun to light one side.
		float n = puffs(p);
		float t = smoothstep(1.0 - cover, 1.0 - cover + 0.16, n);
		float n2 = puffs(p + sun.xz * 0.012);
		float lit = clamp(0.62 + (n - n2) * 5.0, 0.0, 1.0);
		float thick = smoothstep(1.0 - cover + 0.05, 1.0 - cover + 0.32, n);
		vec3 shade = mix(horizon * 0.72, vec3(0.50, 0.55, 0.63), 0.5);
		vec3 cl = mix(shade, vec3(1.0, 0.98, 0.95) * 1.25, lit * (1.0 - thick * 0.45)) * cloud_light;
		cl += sun_tint * pow(to_sun, 12.0) * (1.0 - thick) * 0.6;
		float fade = smoothstep(0.015, 0.16, d.y);
		// High thin streaks above.
		vec2 h = d.xz / (d.y + 0.25) * vec2(0.05, 0.13) + drift * 0.4;
		float wisp = smoothstep(0.55, 0.95, textureLod(noise_t, h, 0.0).r * 0.6 + textureLod(noise_t, h * 3.1, 0.0).g * 0.4) * 0.30;
		c = mix(c, vec3(1.0) * cloud_light, wisp * fade);
		c = mix(c, cl, t * fade * 0.96);
	}
	COLOR = c;
}
