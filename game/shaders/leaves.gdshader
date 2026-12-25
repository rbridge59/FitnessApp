shader_type spatial;
render_mode cull_disabled, depth_prepass_alpha;
uniform sampler2D leaf_t : source_color, filter_linear_mipmap, repeat_disable;
uniform vec3 tint = vec3(1.0);
uniform float flowers = 0.0;
uniform float wind = 1.0;
varying vec4 vary;

void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 o = MODEL_MATRIX[3].xyz;
	float gust = sin(dot(o.xz, vec2(0.021, 0.034)) + TIME * 0.9) * 0.5 + 0.5;
	float sway = (0.4 + gust) * wind * 0.012 * max(VERTEX.y, 0.0);
	float flutter = sin(TIME * 5.0 + dot(w, vec3(2.1, 1.3, 1.7))) * 0.025 * wind;
	w += vec3(sin(TIME * 1.1 + o.x) * sway + flutter, flutter * 0.6, cos(TIME * 0.9 + o.z) * sway * 0.6);
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;
	vary = vec4(COLOR.rg, INSTANCE_CUSTOM.x, 0.0);
}

void fragment() {
	vec4 t = texture(leaf_t, UV);
	// Shrunk copies lose their thin leaves; scale the edge test to keep crowns full at a distance.
	float lod = textureQueryLod(leaf_t, UV).y;
	float a = t.a * (1.0 + max(lod, 0.0) * 0.22);
	ALPHA = a;
	ALPHA_SCISSOR_THRESHOLD = 0.42;
	vec3 c = t.rgb * tint * (0.78 + 0.35 * vary.g) * mix(vec3(0.80, 0.93, 0.80), vec3(1.22, 1.07, 0.82), vary.b);
	c = mix(c, vec3(0.85, 0.60, 0.02), flowers * step(0.45, vary.g) * smoothstep(0.35, 0.8, vary.r) * smoothstep(0.55, 0.15, UV.y * 2.0 - floor(UV.y * 2.0)));
	ALBEDO = c * vary.r;
	AO = vary.r;
	if (!FRONT_FACING) NORMAL = -NORMAL;
	ROUGHNESS = 0.72;
	SPECULAR = 0.22;
	BACKLIGHT = c * 0.55 * vary.r;
}
