"""Writes shared/routes/british-coast.json: the one definition of the British coast route.

The web app and the game engine version both read that file, so change the route here and
re-run:  python3 scripts/coast/make_route.py
Axes: x = east, y = north, z = height above sea level, all in metres. The sea is to the south.
"""
import json, math, pathlib
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
STEP = 10.0
# The place is invented. The anchor only gives saved rides a sensible spot on a map (Sussex coast).
LAT0, LON0 = 50.7600, 0.1500

# Road control points (x, y, height), clockwise from the harbour.
ROAD = [
    (0, 0, 4), (400, -30, 4), (900, 0, 5), (1300, 60, 15), (1700, -60, 37), (2150, -200, 59),
    (2600, -250, 72), (2980, -110, 67), (3250, 250, 54), (3150, 700, 38), (2750, 1000, 22),
    (2200, 1060, 9), (1700, 1250, 20), (1150, 1200, 36), (600, 1010, 27), (150, 760, 14),
    (-250, 450, 7), (-300, 130, 4),
]
# Land is north of this line.
COAST = [
    (-6000, -900), (-3000, -420), (-1500, -260), (-700, -130), (-350, -90), (0, -70), (400, -125), (900, -110),
    (1120, -90), (1300, -42), (1500, -60), (1700, -116), (1900, -180), (2150, -254), (2400, -298), (2600, -314),
    (2790, -376), (2960, -296), (3120, -186), (3600, -120), (4200, 60), (5000, 120), (7000, -200), (9000, -300),
]
RIVER = [(2500, 3600), (2350, 2600), (2150, 1800), (2230, 1300), (2200, 1060), (2050, 850), (1650, 760),
         (1500, 560), (1250, 480), (1120, 260), (1060, 20), (1040, -260)]


def spline(points, closed, step=2.0):
    """Centripetal Catmull-Rom through the points, returned as dense (x, y, ...) rows."""
    p = [np.array(q, float) for q in points]
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        if closed:
            a, b, c, d = p[i - 1], p[i], p[(i + 1) % n], p[(i + 2) % n]
        else:
            b, c = p[i], p[i + 1]
            a = p[i - 1] if i else 2 * b - c
            d = p[i + 2] if i + 2 < n else 2 * c - b
        t = [0.0]
        for u, v in ((a, b), (b, c), (c, d)):
            t.append(t[-1] + math.sqrt(math.dist(u[:2], v[:2])))
        m = max(2, int(math.dist(b[:2], c[:2]) / step))
        for s in np.linspace(t[1], t[2], m, endpoint=False):
            f = lambda q0, q1, t0, t1: ((t1 - s) * q0 + (s - t0) * q1) / (t1 - t0)
            a1, a2, a3 = f(a, b, t[0], t[1]), f(b, c, t[1], t[2]), f(c, d, t[2], t[3])
            b1, b2 = f(a1, a2, t[0], t[2]), f(a2, a3, t[1], t[3])
            out.append(f(b1, b2, t[1], t[2]))
    if not closed:
        out.append(p[-1])
    return np.array(out)


def main():
    pts = spline(ROAD, True)
    loop = np.vstack([pts, pts[:1]])
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(loop[:, :2], axis=0).T))])
    n = round(d[-1] / STEP)
    at = np.linspace(0, d[-1], n + 1)
    xyz = np.column_stack([np.interp(at, d, loop[:, k]) for k in range(3)])
    # Small natural undulations, then smoothing, both wrapped so the loop joins cleanly.
    ph = at[:-1] / d[-1] * 2 * math.pi
    z = xyz[:-1, 2] + (0.9 * np.sin(17 * ph) + 0.6 * np.sin(31 * ph + 1)) * np.clip((xyz[:-1, 2] - 5) / 12, 0, 1)
    k = np.hanning(15); k /= k.sum()
    z = np.convolve(np.concatenate([z[-7:], z, z[:7]]), k, 'valid')
    xyz[:, 2] = np.append(z, z[0])

    def dist_at(x, y):
        return float(round(at[np.argmin(np.hypot(xyz[:, 0] - x, xyz[:, 1] - y))], 0))

    zones = [("harbour", -300, 130, 0, 0), ("beach", 330, -30, 1200, 45), ("cliffs", 1200, 45, 3010, -80),
             ("downs", 3010, -80, 3180, 650), ("woods", 3180, 650, 2330, 1040), ("river", 2330, 1040, 1950, 1150),
             ("farmland", 1950, 1150, 150, 760), ("village", 150, 760, 330, -30)]
    marks = [round(dist_at(a, b)) for _, a, b, *_ in zones[1:]]
    names = [z[0] for z in zones[1:]]
    zone_out = [{"type": nm, "from": marks[i], "to": marks[(i + 1) % len(marks)]} for i, nm in enumerate(names)]

    points = []
    for i in range(n + 1):
        x, y, h = xyz[i]
        points.append({"d": round(float(at[i]), 2), "x": round(float(x), 2), "y": round(float(y), 2), "z": round(float(h), 2),
                       "lat": round(LAT0 + y / 111320, 7), "lon": round(LON0 + x / (111320 * math.cos(math.radians(LAT0))), 7)})
    grade = np.diff(xyz[:, 2]) / np.diff(at) * 100
    out = {
        "format": 1, "id": "british-coast", "name": "British Coast", "closed": True,
        "axes": "x east, y north, z height above sea level; metres. Sea is south of coastline. Ride in order of d; last point repeats the first.",
        "origin": {"lat": LAT0, "lon": LON0}, "seaLevel": 0,
        "lengthM": round(float(at[-1]), 1), "ascentM": round(float(np.clip(np.diff(xyz[:, 2]), 0, None).sum()), 1),
        "roadWidthM": 7.0, "zones": zone_out,
        "coastline": [[round(float(v), 1) for v in p] for p in spline(COAST, False, 40)],
        "river": {"widthM": 16, "path": [[round(float(v), 1) for v in p] for p in spline(RIVER, False, 25)]},
        "bridges": [{"d": dist_at(1060, 20), "lengthM": 40}, {"d": dist_at(2200, 1060), "lengthM": 40}],
        "landmarks": [
            {"type": "lighthouse", "x": 2790, "y": -325}, {"type": "harbour", "x": -120, "y": -60},
            {"type": "pier", "x": 560, "y": -120}, {"type": "church", "x": 60, "y": 330},
            {"type": "windmill", "x": 1330, "y": 1330}, {"type": "castle_ruin", "x": 1900, "y": 60},
        ],
        "points": points,
    }
    f = ROOT / "shared/routes/british-coast.json"
    f.write_text(json.dumps(out, separators=(",", ":")).replace('{"d":', '\n{"d":') + "\n")
    print(f"{out['lengthM']} m, climb {out['ascentM']} m, grade {grade.min():.1f} to {grade.max():.1f} %, {len(points)} points")
    print(zone_out, out["bridges"])


main()
