// Shared map lookups. World metres: x east, z south.
uniform sampler2D height_map : filter_linear, repeat_disable;
uniform sampler2D colour_map : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D mask_map : filter_linear_mipmap, repeat_disable;
uniform vec4 map_area; // x0, y0, width, height in metres; y counts north

vec2 map_uv(vec2 xz) { return vec2(xz.x - map_area.x, -xz.y - map_area.y) / map_area.zw; }
bool on_map(vec2 uv) { return uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0; }
// The painted map is lighter than real ground, so deepen it here.
vec3 ground_tint(vec2 uv) { return pow(textureLod(colour_map, uv, 0.0).rgb, vec3(1.6)) * vec3(0.50, 0.53, 0.50); }
