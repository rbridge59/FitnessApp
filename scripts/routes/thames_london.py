"""Makes the central London rowing route from open map data (run overture_london.py first to download it):

    python3 scripts/routes/thames_london.py FOLDER

* shared/routes/thames-london.json: the 10 km loop, the river's outline, its bridges and the lanes under them
* public/models/london.bin: the buildings, parks and trees along it (layout described at the bottom)

Map data © OpenStreetMap contributors (ODbL), via Overture Maps.
"""
import array, collections, json, math, pathlib, sys
import pyarrow.parquet as pq, shapely
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

SRC, ROOT = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parents[2]
LENGTH, STEP, LAND = 10000, 10, 4.2  # metres; LAND is how far the streets stand above the water
TURN = 34  # how far off the middle the lanes are where the loop turns round
LAT0, LON0 = 51.4965, -0.1200
MY, MX = 111320, 111320 * math.cos(math.radians(LAT0))


def rows(kind):
    out = []
    for r in pq.read_table(SRC / f"{kind}.parquet").to_pylist():
        r["name"] = (r.get("names") or {}).get("primary")
        r["geom"] = shapely.transform(shapely.from_wkb(r["geometry"]), lambda a: (a - [LON0, LAT0]) * [MX, MY])
        out.append(r)
    return out


def polygons(g):
    return [p for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])) if p.geom_type == "Polygon" and p.area > 0.2]


# ---------- The river ----------
AREA = box(-900, -1100, 4300, 2300)
river = unary_union([r["geom"].buffer(0) for r in rows("water") if r["subtype"] == "river" and "Polygon" in r["geom"].geom_type]).buffer(0.5).buffer(-0.5).intersection(AREA)
river = max(polygons(river), key=lambda p: p.area)
full = Polygon(river.exterior)  # without the holes that bridge piers leave in it
infra = rows("infrastructure")


def bridge_shape(name):
    return max((r["geom"] for r in infra if r["name"] == name and r["subtype"] == "bridge" and "Polygon" in r["geom"].geom_type), key=lambda g: g.area)


# Spans are listed from the left bank (north or west) to the right. `lane` picks the opening used going downstream and back up.
BRIDGES = [
    ("Lambeth Bridge", "lambeth", "steel_arches", [38, 45, 50, 45, 38], 2, 2),
    ("Westminster Bridge", "westminster", "iron_arches", [29, 32, 35, 37, 35, 32, 29], 4, 2),
    ("Hungerford Bridge", "hungerford", "truss", [40, 47, 47, 47, 47, 47, 40], 3, 2),
    ("Waterloo Bridge", "waterloo", "stone_beams", [71, 73, 73, 73, 71], 3, 1),
    ("Blackfriars Bridge", "blackfriars", "iron_arches", [47, 53, 56, 53, 47], 3, 1),
    ("Blackfriars Railway Bridge", "blackfriars_rail", "rail_arches", [47, 53, 56, 53, 47], 3, 1),
    ("Millennium Bridge", "millennium", "blade", [81, 144, 108], 1, 1),
    ("Southwark Bridge", "southwark", "steel_arches", [42, 64, 73, 64, 42], 3, 1),
    ("Cannon Street Railway Bridge", "cannon_street", "rail_beams", [38, 42, 42, 42, 38], 3, 1),
    ("London Bridge", "london", "concrete_arches", [79, 104, 79], 1, 1),
    ("Tower Bridge", "tower", "tower", [82, 61, 82], 1, 1),
]
DECK = {"lambeth": 9.5, "westminster": 8.6, "hungerford": 9.6, "waterloo": 10.4, "blackfriars": 9.4, "blackfriars_rail": 10.2, "millennium": 11.6, "southwark": 9.6, "cannon_street": 9.8, "london": 11.0, "tower": 10.6}


def axis(shape):
    """The long centre line of a bridge, and its width."""
    c = list(shape.minimum_rotated_rectangle.exterior.coords)
    if math.dist(c[0], c[1]) < math.dist(c[1], c[2]):
        c = c[1:] + c[1:2]
    mid = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    return LineString([mid(c[0], c[3]), mid(c[1], c[2])]), min(math.dist(c[0], c[1]), math.dist(c[1], c[2]))


bridges = []
for name, key, kind, spans, down, up in BRIDGES:
    line, width = axis(bridge_shape(name))
    width = {"hungerford": 15, "blackfriars": 32, "blackfriars_rail": 25, "cannon_street": 24, "millennium": 4, "tower": 18}.get(key, width)
    a, b = line.coords
    far = LineString([(a[0] * 2 - b[0], a[1] * 2 - b[1]), (b[0] * 2 - a[0], b[1] * 2 - a[1])])
    wet = max((g for g in getattr(far.intersection(full), "geoms", [far.intersection(full)]) if g.distance(line) < 5), key=lambda g: g.length)
    a, b = wet.coords[0], wet.coords[-1]
    bridges.append({"name": name, "key": key, "type": kind, "a": a, "b": b, "widthM": width, "deckM": DECK[key], "parts": spans, "lanes": (down, up)})

# The middle of the river: start from the bridges and settle halfway between the banks.
mids = [((b["a"][0] + b["b"][0]) / 2, (b["a"][1] + b["b"][1]) / 2) for b in bridges]


def spaced(pts, step):
    l = LineString(pts)
    n = max(2, round(l.length / step))
    return [l.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)]


def smoothed(p, k):
    n = len(p)
    out = []
    for i in range(n):
        h = min(k, i, n - 1 - i)
        out.append(tuple(sum(q[j] for q in p[i - h:i + h + 1]) / (2 * h + 1) for j in (0, 1)))
    return out


def chord(p, t):
    """The two banks straight across from p, left bank first, for travel direction t."""
    l = LineString([(p[0] - t[1] * 260, p[1] + t[0] * 260), (p[0] + t[1] * 260, p[1] - t[0] * 260)]).intersection(full)
    g = min(getattr(l, "geoms", [l]), key=lambda g: g.distance(Point(p)))
    return g.coords[0], g.coords[-1]


def heading(p, i, k=3):
    a, b = p[max(0, i - k)], p[min(len(p) - 1, i + k)]
    l = math.dist(a, b)
    return (b[0] - a[0]) / l, (b[1] - a[1]) / l


mid = spaced([(-560, -1010), *mids, (3420, 800), (3760, 660), (4100, 560)], 20)
for _ in range(14):
    mid = [tuple((u + v) / 2 for u, v in zip(*chord(p, heading(mid, i)))) for i, p in enumerate(mid)]
    mid = spaced(smoothed(mid, 6), 20)
centre = LineString(mid)

# Work out where the piers stand, which bank is the left one, and the two lanes through each bridge.
for b in bridges:
    m = Point((b["a"][0] + b["b"][0]) / 2, (b["a"][1] + b["b"][1]) / 2)
    b["s"] = centre.project(m)
    p, q = centre.interpolate(b["s"] - 15).coords[0], centre.interpolate(b["s"] + 15).coords[0]
    if (q[0] - p[0]) * (b["a"][1] - p[1]) - (q[1] - p[1]) * (b["a"][0] - p[0]) < 0:
        b["a"], b["b"] = b["b"], b["a"]
    b["lengthM"], total = math.dist(b["a"], b["b"]), sum(b["parts"])
    ends = [0.0]
    for w in b["parts"]:
        ends.append(ends[-1] + w / total)
    # Real piers show up as holes in the river. Use those where the map has them all.
    ax = LineString([b["a"], b["b"]])
    real = sorted((ax.project(h.centroid) / b["lengthM"] for h in map(Polygon, river.interiors) if h.distance(ax) < b["widthM"] / 2 and h.area > 8))
    real = [f for i, f in enumerate(real) if 0.03 < f < 0.97 and (i == 0 or f - real[i - 1] > 0.04)]
    print(f"  {b['name']}: {len(real)} piers mapped of {len(ends) - 2}", [round(f, 3) for f in real])
    if len(real) == len(ends) - 2: ends = [0.0, *real, 1.0]
    b["ends"] = ends
    # Offsets from the middle of the river, positive towards the right bank.
    spot = lambda f: (f - 0.5) * b["lengthM"]
    gap = lambda i: (spot(ends[i]) + spot(ends[i + 1])) / 2
    down, up = b.pop("lanes")
    apart = 0 if down != up else min(26, (ends[down + 1] - ends[down]) * b["lengthM"] * 0.24)
    b["off"] = (gap(down) + apart, gap(up) - apart)


def offset(s, way):
    """How far right of the middle to row, going downstream (way 0) or back up (way 1)."""
    pts = [(b["s"], b["off"][way]) for b in bridges]
    pts = [(pts[0][0] + 75, TURN * (1 - 2 * way)), *pts[1:], (pts[-1][0] + 330, TURN * (1 - 2 * way))]
    if s <= pts[0][0]: return pts[0][1]
    for (s0, o0), (s1, o1) in zip(pts, pts[1:]):
        if s <= s1:
            t = min(1, max(0, ((s - s0) / (s1 - s0) - 0.12) / 0.76))
            return o0 + (o1 - o0) * t * t * t * (t * (6 * t - 15) + 10)
    return pts[-1][1]


def lane(s0, s1, way):
    out = []
    n = round((s1 - s0) / 5)
    for i in range(n + 1):
        s = s0 + (s1 - s0) * i / n
        p, a, b = (centre.interpolate(v).coords[0] for v in (s, s - 20, s + 20))
        l, o = math.dist(a, b), offset(s, way)
        out.append((p[0] + (b[1] - a[1]) / l * o, p[1] - (b[0] - a[0]) / l * o))
    return out


def turn(p, q, t, k):
    """A half circle from lane end p to lane start q, bulging along direction t."""
    c, r = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), math.dist(p, q) / 2
    u = ((p[0] - c[0]) / r, (p[1] - c[1]) / r)
    return [(c[0] + r * (math.cos(a) * u[0] + k * math.sin(a) * t[0]), c[1] + r * (math.cos(a) * u[1] + k * math.sin(a) * t[1])) for a in (math.pi * i / 24 for i in range(1, 24))]


def loop(west, east):
    d, u = lane(west, east, 0), lane(west, east, 1)[::-1]
    along = lambda s: [(b - a) / 20 for a, b in zip(centre.interpolate(s - 10).coords[0], centre.interpolate(s + 10).coords[0])]
    te, tw = along(east), [-v for v in along(west)]
    pts = d + turn(d[-1], u[0], te, 1) + u + turn(u[-1], d[0], tw, 1)
    pts = spaced(pts + pts[:1], 5)[:-1]
    for _ in range(3):  # round off, going all the way round
        n = len(pts)
        pts = [tuple(sum(pts[(i + k) % n][j] for k in range(-6, 7)) / 13 for j in (0, 1)) for i in range(n)]
    return pts


west = bridges[0]["s"] + 75
lo, hi = bridges[-1]["s"] + 100, centre.length - 30
for _ in range(30):
    east = (lo + hi) / 2
    pts = loop(west, east)
    long = LineString(pts + pts[:1]).length
    lo, hi = (east, hi) if long < LENGTH else (lo, east)
print("loop", round(long, 2), "m; turns", round(east - bridges[-1]["s"]), "m past Tower Bridge of a possible", round(centre.length - bridges[-1]["s"]))
ring = LineString(pts + pts[:1])
line = [ring.interpolate(i / (LENGTH // STEP), normalized=True).coords[0] for i in range(LENGTH // STEP + 1)]
line[-1] = line[0]
OX, OY = line[0]
at = lambda p: (round(p[0] - OX, 2), round(p[1] - OY, 2))
lat0, lon0 = LAT0 + OY / MY, LON0 + OX / MX
mx = 111320 * math.cos(math.radians(lat0))  # what the app uses, from the first point

points, tight, near = [], 1e9, 1e9
for i, p in enumerate(line):
    x, y = at(p)
    points.append({"d": i * STEP, "x": x, "y": y, "z": 0, "lat": round(lat0 + y / MY, 7), "lon": round(lon0 + x / mx, 7)})
    near = min(near, river.exterior.distance(Point(p)))
    a, b = line[(i - 3) % (len(line) - 1)], line[(i + 3) % (len(line) - 1)]
    turned = abs((math.atan2(b[1] - p[1], b[0] - p[0]) - math.atan2(p[1] - a[1], p[0] - a[0]) + math.pi) % (2 * math.pi) - math.pi)
    tight = min(tight, 30 / max(turned, 1e-9))
print("tightest bend", round(tight), "m; closest to a bank", round(near), "m")

half = LENGTH / 2
out_bridges = []
for b in bridges:
    ax = LineString([b["a"], b["b"]])
    piers = [ax.interpolate(f, normalized=True) for f in b["ends"][1:-1]]
    hits = ring.intersection(ax)
    hits = sorted(ring.project(h) for h in getattr(hits, "geoms", [hits]) if not h.is_empty)
    clear = min((ring.distance(p) for p in piers), default=99)
    print(f"  {b['name']:30} {round(b['lengthM'])} m, passed at {[round(h) for h in hits]}, piers {clear:.0f} m from the lane")
    out_bridges.append({"name": b["name"], "key": b["key"], "type": b["type"], "deckM": b["deckM"], "widthM": round(b["widthM"], 1), "left": at(b["a"]), "right": at(b["b"]), "piers": [at(p.coords[0]) for p in piers], "passedAt": [round(h) for h in hits]})

# ---------- The city ----------
near_river = river.intersection(box(-560, -900, 4250, 2200))
shapely.prepare(near_river)
buildings, parts = rows("building"), collections.defaultdict(list)
for p in rows("building_part"):
    parts[p["building_id"]].append(p)

ROOFS = {"flat": 0, None: 0, "pyramidal": 1, "dome": 2, "onion": 2, "gabled": 3, "half_hipped": 3, "gambrel": 3, "round": 4, "hipped": 5, "mansard": 6, "skillion": 7}
# How walls are drawn: 0 stone, 1 brick, 2 concrete (all with windows), 3 glass, 4 plain, 5 gothic stone.
STONE, BRICK, CONCRETE, GLASS, PLAIN, GOTHIC = range(6)
LOOK = {  # style, wall colour, roof colour; None keeps the mapped colour
    "Palace of Westminster": (GOTHIC, "#CDAF7E", "#5E6468"), "Elizabeth Tower": (GOTHIC, None, None), "Victoria Tower": (GOTHIC, "#CDAF7E", None),
    "St Paul's Cathedral": (PLAIN, None, None), "Southwark Cathedral": (GOTHIC, "#B9B1A0", None), "White Tower": (PLAIN, "#CFC4AC", "#7C8084"),
    "Tower Bridge North Tower": (STONE, "#C9BFA9", "#5D666E"), "Tower Bridge South Tower": (STONE, "#C9BFA9", "#5D666E"),
    "HMS Belfast": (PLAIN, "#8794A0", "#5E676F"), "City Hall": (GLASS, "#5E7078", "#6F7C82"), "Tate Modern": (PLAIN, "#8A5A45", "#6B5B52"),
    "Shakespeare's Globe": (PLAIN, "#EFE9DA", None), "National Theatre": (CONCRETE, "#A8A297", "#8F8B83"), "Royal Festival Hall": (CONCRETE, "#D9D6CD", "#6F8F86"),
    "County Hall": (STONE, "#D8CFBB", "#8C5A44"), "Somerset House": (STONE, "#D5CDB9", "#6A7075"), "OXO Tower Wharf": (BRICK, "#9A6A50", None),
    "Shell Mex House": (STONE, "#E2DDCF", None), "Custom House": (STONE, "#D8D0BC", "#6A7075"), "The Shard": (GLASS, "#9DB4BD", "#9DB4BD"),
    "The Monument to the Great Fire of London": (PLAIN, "#DED7C6", "#C9A24B"),
}
SKIP = {"London Eye"}  # drawn as a proper wheel by the app
MATERIAL = {"glass": GLASS, "brick": BRICK, "stone": STONE, "concrete": CONCRETE, "plaster": STONE, "wood": PLAIN, "metal": PLAIN}
STONES, BRICKS, GREYS, GLASSES = ["#D9D1BE", "#CFC6B2", "#E0DACA", "#C8BFAC", "#D3C7AE"], ["#A07A5C", "#8E5B46", "#B08A68", "#94664E", "#A98C6C"], ["#B4B0A8", "#C4C1B9", "#A29F98"], ["#6E8894", "#5C7480", "#7F97A0", "#4F6872"]
SLATES = ["#5A6067", "#666B70", "#74777A", "#83827C"]


def rgb565(h):
    v = int(h.lstrip("#")[:6], 16)
    return ((v >> 19) & 31) << 11 | ((v >> 10) & 63) << 5 | ((v >> 3) & 31)


def pick(seq, x, y, k=0):
    return seq[int(abs(math.sin(x * 12.9 + y * 78.2 + k) * 43758.5)) % len(seq)]


solids, stats = [], collections.Counter()


def solid(r, owner, base):
    """One building, or one part of a detailed one."""
    g = r["geom"]
    c = g.centroid
    d = g.distance(near_river)
    look = LOOK.get(owner["name"])
    top = r["height"] or (r["num_floors"] and r["num_floors"] * 3.3 + 1) or (r is not owner and (owner["height"] or (owner["num_floors"] or 0) * 3.3 + 1)) or 0
    if top <= 1.2 and r is not owner: top = (r["min_height"] or 0) + 4
    if not top or top <= 1.2:
        small = g.area < 60 or r.get("class") in ("garages", "garage", "shed", "service", "roof", "kiosk")
        top = 4 if small else {"house": 9, "terrace": 10, "church": 13}.get(r.get("class")) or pick([12, 15, 17, 19, 21, 23], c.x, c.y) * (0.8 if d > 500 else 1)
    low = r["min_height"] or 0
    if r.get("class") == "roof" and not low: low = max(0, top - 0.8)
    roof, rise = ROOFS.get(r["roof_shape"], 0), r["roof_height"] or 0
    if roof and not rise: rise = min(top - low, {2: math.sqrt(g.area / math.pi), 7: 2}.get(roof, 4))
    rise = min(rise, top - low)
    style = look[0] if look else MATERIAL.get(r["facade_material"] or owner["facade_material"])
    if style is None:
        if top > 65 or (top > 32 and owner["class"] in ("office", "commercial")): style = GLASS
        elif owner["class"] in ("house", "terrace", "residential", "school", "semidetached_house"): style = BRICK
        else: style = pick([STONE, STONE, STONE, BRICK, BRICK, CONCRETE, GLASS], c.x, c.y, 3)
    palette = {GLASS: GLASSES, BRICK: BRICKS, CONCRETE: GREYS}.get(style, STONES)
    wall = (look and look[1]) or r["facade_color"] or owner["facade_color"] or pick(palette, c.x, c.y, 5)
    top_colour = (look and look[2]) or r["roof_color"] or owner["roof_color"] or pick(SLATES, c.x, c.y, 7)
    if (r["roof_material"] or "") == "copper" and not r["roof_color"]: top_colour = "#7FA695"
    turn = r["roof_direction"]
    if turn is None and r["roof_orientation"] == "across": turn = 1000
    for p in polygons(g):
        p = p.simplify(0.12 if r is not owner else 0.35 if d < 300 else 0.8)
        if p.is_empty or p.geom_type != "Polygon" or p.area < (0.2 if r is not owner else 14): continue
        rings = [list(p.exterior.coords)[:-1]] + [list(h.coords)[:-1] for h in p.interiors if Polygon(h).area > 12]
        solids.append((rings, [style, round((base + top) * 10), round((base + low) * 10 if low else base * 10 - 6), roof, round(rise * 10), -1 if turn is None else round(turn), rgb565(wall), rgb565(top_colour)]))
        stats[style] += 1


for b in buildings:
    g = b["geom"]
    if b["name"] in SKIP or (b["level"] or 0) < 0 or b["is_underground"] or b["class"] == "houseboat": continue
    if b["class"] == "bridge_structure" and "Tower Bridge" not in (b["name"] or ""): continue
    if b["class"] == "train_station" and "Blackfriars" in (b["name"] or ""): continue  # part of the bridge
    d, h = g.distance(near_river), max([b["height"] or 0, (b["num_floors"] or 0) * 3.3] + [p["height"] or 0 for p in parts[b["id"]]])
    if not (d < 330 or (d < 700 and (h >= 22 or g.area > 700)) or (d < 1500 and h >= 48) or h >= 95): continue
    if "London Eye" in (b["name"] or "") or (b["name"] is None and h in (43.0,) and g.area > 700 and d == 0): continue
    wet = g.intersection(near_river).area > 0.4 * g.area
    if wet and not (b["name"] in LOOK or (b["name"] or "") in ("HMS Wellington", "The Tattershall Castle")): continue
    base = 0 if wet else LAND
    mine = [p for p in parts[b["id"]] if not p["is_underground"]]
    if mine:
        for p in mine: solid(p, b, base)
        # Where the parts leave most of the outline bare, the outline is needed too.
        if unary_union([p["geom"].buffer(0) for p in mine]).area < 0.6 * g.area and b["name"] not in LOOK: solid({**b, "height": b["height"] or 10}, b, base)
    else: solid(b, b, base)
print(len(solids), "solids", dict(stats))

trees = [r["geom"].coords[0] for r in rows("land") if r["class"] == "tree" and r["geom"].geom_type == "Point" and r["geom"].distance(near_river) < 260 and not near_river.contains(r["geom"])]
GREEN = {"park", "garden", "grass", "recreation_ground", "village_green", "playground", "flowerbed", "meadow", "churchyard", "cemetery"}
greens = [p.simplify(0.8) for r in rows("land_use") + rows("land") if r["class"] in GREEN and "Polygon" in r["geom"].geom_type and r["geom"].distance(near_river) < 450 for p in polygons(r["geom"].buffer(0).difference(river)) if p.area > 60]
print(len(trees), "trees", len(greens), "greens")

# ---------- Files ----------
bank = river.simplify(0.6)
marks = []
for b in buildings:
    if b["name"] in ("Elizabeth Tower", "Victoria Tower", "St Paul's Cathedral", "The Shard", "HMS Belfast", "Tate Modern", "White Tower", "City Hall", "Shakespeare's Globe", "London Eye"):
        marks.append({"type": b["name"], **dict(zip(("x", "y"), at(b["geom"].centroid.coords[0])))})
eye = next(b for b in buildings if b["name"] == "London Eye")["geom"]
eye_axis, _ = axis(eye)
piers = [{"outline": [at(c) for c in p.exterior.coords[:-1]]} for r in infra if r["class"] == "pier" and "Polygon" in r["geom"].geom_type and r["geom"].intersects(near_river) for p in polygons(r["geom"].simplify(0.4))]
data = {
    "format": 1, "id": "thames-london", "name": "River Thames, central London", "closed": True,
    "credit": "Map data © OpenStreetMap contributors (ODbL), via Overture Maps",
    "axes": "x east, y north, z up, metres", "origin": {"lat": round(lat0, 7), "lon": round(lon0, 7)}, "waterLevel": 0, "landLevel": LAND,
    "lengthM": LENGTH, "ascentM": 0,
    "notes": "The loop runs downstream on the right of the river from Lambeth to beyond Tower Bridge, then back up the other side. Bridge ends are where each meets the banks; left and right are as seen going downstream.",
    "bridges": out_bridges, "landmarks": marks,
    "eye": {"a": at(eye_axis.coords[0]), "b": at(eye_axis.coords[1]), "diameterM": 120, "topM": 136.5},
    "piers": piers,
    "river": {"outline": [at(c) for c in bank.exterior.coords[:-1]], "islands": [[at(c) for c in h.coords[:-1]] for h in bank.interiors if Polygon(h).area > 30]},
    "points": points,
}
(ROOT / "shared/routes/thames-london.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")

# london.bin is 16-bit whole numbers, lowest byte first. Positions are quarter metres from the start line (x east, y north),
# heights tenths of a metre above the water, colours 5-6-5 bit.
#   [count of solids], then for each: style, top, bottom, roof shape, roof height, roof direction (degrees, -1 none, 1000 across),
#       wall colour, roof colour, count of rings, then for each ring: count of points, x, y, x, y...
#   [count of trees], x, y...      [count of greens], then for each: count of points, x, y...
nums = array.array("H")
put = lambda *v: nums.extend([int(n) & 0xFFFF for n in v])


def put_ring(r):
    put(len(r))
    for c in r: put(round((c[0] - OX) * 4), round((c[1] - OY) * 4))


put(len(solids))
for rings, head in solids:
    put(*head, len(rings))
    for r in rings: put_ring(r)
put(len(trees))
for t in trees: put(round((t[0] - OX) * 4), round((t[1] - OY) * 4))
put(len(greens))
for g in greens: put_ring(list(g.exterior.coords)[:-1])
if sys.byteorder == "big": nums.byteswap()
(ROOT / "public/models/london.bin").write_bytes(nums.tobytes())
for f in ("shared/routes/thames-london.json", "public/models/london.bin"): print(f, (ROOT / f).stat().st_size // 1024, "KB")
