// Cycling clothing: colour masks tinted with each rider's own colours, plus a soft fabric sheen.
shader_type spatial;
uniform sampler2D mask : filter_linear_mipmap_anisotropic, repeat_disable;
uniform vec3 main_colour : source_color = vec3(0.05, 0.25, 0.75);
uniform vec3 second_colour : source_color = vec3(0.02, 0.06, 0.2);
uniform float use_mask = 1.0;
uniform float weave = 0.03;
varying vec3 rest;

void vertex() { rest = VERTEX; }

void fragment() {
	vec3 m = texture(mask, UV).rgb * use_mask;
	vec3 c = mix(main_colour, second_colour, m.r);
	c = mix(c, vec3(0.95), m.g);
	c *= 1.0 - 0.6 * m.b;
	// Creases across the stomach and lower back.
	float fold = sin(rest.y * 95.0 + sin(rest.x * 21.0) * 2.0 + rest.z * 18.0) * sin(rest.z * 23.0 + rest.x * 9.0);
	NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(0.0, fold * weave * 2.0, 0.0, 0.0)).xyz);
	ALBEDO = c;
	ROUGHNESS = 0.62;
	SPECULAR = 0.3;
	RIM = 0.25;
	RIM_TINT = 0.7;
}
