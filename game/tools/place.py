"""Decides where every tree, house, fence and sheep goes. Writes rows of x, y, z, turn, size, variation."""
import json
import numpy as np
from scipy.spatial import cKDTree
from pack import GEN, noise
from terrain import C, D, LEN, N, R, S, T, X0, X1, Y0, Y1, coast, coast_distance, cs, sample, zone_weight

M = np.load("/tmp/terrain_maps.npz"); h = M["h"]; rng = np.random.default_rng(42); rows = {}
at = lambda name, x, y: M[name][np.clip(((np.asarray(y) - Y0) / S).astype(int), 0, h.shape[0] - 1), np.clip(((np.asarray(x) - X0) / S).astype(int), 0, h.shape[1] - 1)]
_cache = {}
def look(name, x, y):
    if name not in _cache: _cache[name] = M[name]
    a = _cache[name]; return a[np.clip(((np.asarray(y) - Y0) / S).astype(int), 0, h.shape[0] - 1), np.clip(((np.asarray(x) - X0) / S).astype(int), 0, h.shape[1] - 1)]
road = lambda d: (np.array([c(d % LEN) for c in cs]), (lambda t: t / np.linalg.norm(t))(np.array([c(d % LEN, 1) for c in cs[:2]])))
face = lambda fx, fy: np.arctan2(-fx, fy)  # turn that points a model's front (-z) along map direction (fx, fy)
taken = []


def put(name, x, y, turn=0., size=1., z=None, var=None): rows.setdefault(name, []).append([x, float(sample(h, np.array([x]), np.array([y]))[0]) if z is None else z, -y, turn, size, rng.random() if var is None else var])
def free(x, y, r): return all((x - a) ** 2 + (y - b) ** 2 > (r + c) ** 2 for a, b, c in taken)
def roadside(d, off):  # off > 0 is left of travel
    p, t = road(d); return p[0] - t[1] * off, p[1] + t[0] * off, p[2], t


W = {"house0": 7.5, "house1": 8.5, "house2": 6.2, "house3": 13.7, "house4": 7.0, "house5": 6.0, "house6": 6.4, "shop0": 7, "shop1": 8, "pub": 16.2}
def houses():
    v = next(z for z in R["zones"] if z["type"] == "village"); L0 = v["from"] + 40; L1 = v["to"] + LEN - 10
    marks = {l["type"]: l for l in R["landmarks"]}; taken.append((marks["church"]["x"], marks["church"]["y"], 26)); taken.append((C[0, 0], C[0, 1], 0))
    for side in (1, -1):
        d = L0; k = 0
        while d < L1:
            front = d > LEN - 330  # the terrace facing the harbour
            pool = ["shop0", "shop1", "house2", "house5", "house6", "house0"] if front else ["house0", "house1", "house3", "house4", "house1", "house6", "house2"]
            nm = pool[int(rng.integers(len(pool)))]
            if front and abs(d - LEN - 120) < 12 and "pub" not in rows: nm = "pub"
            w = W[nm]; gap = rng.uniform(.3, 1.2) if front else rng.uniform(3.5, 12); mid = d + w / 2; back = 8.2 if front else rng.uniform(9.5, 14)
            x, y, z, t = roadside(mid, side * back); ex, ey, _, _ = roadside(mid, side * (back + 4)); s = look("s", ex, ey)
            if s > 34 and look("vd", ex, ey) > 45 and free(ex, ey, 7) and not (side < 0 and front):
                put(nm, x, y, face(t[1] * side, -t[0] * side), z=float(max(z - .05, sample(h, np.array([x]), np.array([y]))[0] - .1)) if front else float(sample(h, np.array([x]), np.array([y]))[0]) + .05); taken.append((ex, ey, w / 2 + 1.5))
                for q in np.arange(-w / 2 + .6, w / 2, 1.0):
                    if rng.random() < .6 and abs(q) > .9: bx, by, _, bt = roadside(mid + q, side * (back - .5)); put("hedge", bx, by, np.arctan2(bt[1], bt[0]), rng.uniform(.32, .6))
                if not front:
                    for q in np.arange(-w / 2 - 2, w / 2 + 2, 3.0):
                        if abs(q + 1.5) > 1.4: bx, by, bz, bt = roadside(mid + q, side * 6.1); put("wall", bx, by, np.arctan2(bt[1], bt[0]))
            d += w + gap; k += 1
    # a second, looser row up the slope behind
    for _ in range(900):
        d = rng.uniform(L0, L1); side = 1 if rng.random() < .75 else -1; off = rng.uniform(34, 105); x, y, _, t = roadside(d, side * off); nm = ["house0", "house1", "house3", "house4", "house6"][rng.integers(5)]
        if look("rd", x, y) > 28 and look("s", x, y) > 45 and look("vd", x, y) > 60 and look("slope", x, y) < .28 and free(x, y, 13): put(nm, x, y, face(t[1] * side, -t[0] * side) + rng.normal(0, .25)); taken.append((x, y, 9))
        if len(taken) > 150: break
    c = marks["church"]; put("church", c["x"], c["y"], face(0, -1))
    for _ in range(46):
        a = rng.uniform(0, 2 * np.pi); r = rng.uniform(9, 24); x, y = c["x"] + np.cos(a) * r, c["y"] + 6 + np.sin(a) * r * 1.2
        if abs(x - c["x"]) > 6.5: put("gravestone", x, y, rng.normal(0, .12), rng.uniform(.8, 1.15))


def landmarks():
    m = {l["type"]: l for l in R["landmarks"]}
    l = m["lighthouse"]; x, y = l["x"], l["y"]
    while look("s", x, y) < 26: y += 2
    put("lighthouse", x, y, face(0, 1)); taken.append((x, y, 16)); print("lighthouse", x, y, "road distance", look("rd", x, y))
    for a in np.linspace(0, 2 * np.pi, 26, endpoint=False): put("fence", x + 11 * np.cos(a), y + 11 * np.sin(a), np.arctan2(-np.cos(a), np.sin(a)) + np.pi, .9)
    l = m["windmill"]; put("windmill", l["x"], l["y"], face(.3, -1)); taken.append((l["x"], l["y"], 16)); rows["windmill_sails"] = [[l["x"] + 3.75 * .287, rows["windmill"][0][1] + 13.55, -(l["y"] - 3.75 * .958), face(.3, -1), 1, 0]]
    l = m["castle_ruin"]; put("castle_ruin", l["x"], l["y"], .4); taken.append((l["x"], l["y"], 26))
    l = m["pier"]; put("pier", l["x"], -92, face(0, -1), z=4.15)
    for b in R["bridges"]: p, t = road(b["d"]); put("bridge", p[0], p[1], face(*t), z=float(p[2]) - .05)
    p, t = road(0); put("gantry", p[0], p[1], face(*t), z=float(p[2]))
    for d in range(1000, int(LEN) - 200, 1000): x, y, z, t = roadside(d, 5.2); put("fingerpost", x, y, face(*t))
    # Harbour: quays on three sides with boats inside
    for x in range(-235, 60, 20): put("quay", x, -78, np.pi, z=.9)
    for y in range(-92, -200, -20): put("quay", 62, y, np.pi / 2, z=.9)
    for x in range(56, -70, -20): put("quay", x, -204, 0, z=.9)
    for y in range(-92, -160, -20): put("quay", -236, y, -np.pi / 2, z=.9)
    k = 0
    for _ in range(400):
        x, y = rng.uniform(-225, 48), rng.uniform(-192, -88)
        if free(x, y, 5): put(f"boat{rng.integers(4)}", x, y, rng.normal(.5, .35), rng.uniform(.9, 1.15), z=0.); taken.append((x, y, 5)); k += 1
        if k > 26: break
    for _ in range(18): x = rng.uniform(150, 420); put(f"boat{rng.integers(2, 4)}", x, -98 + rng.uniform(-4, 6) - x * .02, rng.uniform(0, 6), z=float(sample(h, np.array([x]), np.array([-98.]))[0]) + .35)
    for x, y in ((900, -900), (1700, -1200), (-300, -700), (2500, -1000), (300, -1300)): put("boat0", x, y, rng.uniform(0, 6), 1.8, z=0.)


def seafront():
    beach = next(z for z in R["zones"] if z["type"] == "beach"); i = 0
    for d in np.arange(-240, beach["to"] - 170, 32): x, y, z, t = roadside(d, -5.0); put("lamp", x, y, face(-t[0], -t[1]) if False else np.arctan2(-t[1], -t[0]) + np.pi / 2 - np.pi / 2, z=z + .1)
    for d in np.arange(-200, beach["to"] - 190, 47): x, y, z, t = roadside(d + 9, -5.1); put("bench", x, y, face(t[1], -t[0]), z=z + .1)
    for d in np.arange(330, 1010, 3.3):
        x, y, z, t = roadside(d, -13)
        if abs(x - 560) > 9 and int(d / 3.3) % 13 != 0: put(f"beach_hut{i % 6}", x, y, face(t[1], -t[0])); i += 1
    for d in np.arange(LEN - 1100, LEN - 260, 38):
        x, y, z, t = roadside(d, 5.1 * (1 if int(d / 38) % 2 else -1)); put("lamp", x, y, np.arctan2(-t[1], -t[0]) + (np.pi if int(d / 38) % 2 else 0), z=z + .1)


def country():
    cl = next(z for z in R["zones"] if z["type"] == "cliffs"); dn = next(z for z in R["zones"] if z["type"] == "downs"); fm = next(z for z in R["zones"] if z["type"] == "farmland"); wd = next(z for z in R["zones"] if z["type"] == "woods")
    for d in np.arange(cl["from"], wd["from"], 50):
        for s in (4.7, -4.7): x, y, z, t = roadside(d, s); put("marker", x, y, face(*t))
    # Cliff-edge fence, a safe walk back from the drop
    x = np.arange(1560, 3500, 1.); y = np.interp(x, coast[:, 0], coast[:, 1]); k = np.array([1 / 60] * 60); y = np.convolve(np.pad(y, 30, "edge"), k, "same")[30:-30] + 21; s = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))]
    q = np.arange(0, s[-1], 3); fx, fy = np.interp(q, s, x), np.interp(q, s, y)
    for a, b, c, e in zip(fx[:-1], fy[:-1], fx[1:], fy[1:]):
        if look("rd", a, b) > 7 and look("s", a, b) > 13 and rng.random() > .02: put("fence", a, b, np.arctan2(e - b, c - a))
    # Hedges on field edges and along the farm road
    n = 0; edge, farm = M["edge"], M["farm"]; jj, ii = np.nonzero((edge < 3.2) & (farm > .6) & (M["rd"] > 9) & (M["rd"] < 620) & (M["vd"] > 45)); order = rng.permutation(len(ii)); keep = {}
    for i, j in zip(ii[order], jj[order]):
        x, y = X0 + (i + .5) * S, Y0 + (j + .5) * S; c = (int(x // 2.0), int(y // 2.0))
        if any((c[0] + a, c[1] + b) in keep for a in (-1, 0, 1) for b in (-1, 0, 1)) or not free(x, y, 3): continue
        keep[c] = 1; gj, gi = np.gradient(edge[max(j - 4, 0):j + 5, max(i - 4, 0):i + 5].astype(float)); a = edge[max(j - 4, 0):j + 5, max(i - 4, 0):i + 5]; yy, xx = np.nonzero(a < 3.4)
        ang = .5 * np.arctan2(2 * np.cov(xx, yy)[0, 1], np.var(xx) - np.var(yy)) if len(xx) > 3 else 0; put("hedge", x, y, ang, rng.uniform(.95, 1.35)); n += 1
        if rng.random() < .035 and look("rd", x, y) > 11: put(["oak1", "ash1", "oak2", "ash2"][rng.integers(4)], x, y, rng.uniform(0, 6), rng.uniform(.55, .9))
    for s in (1, -1):
        for d in np.arange(fm["from"] + 60, fm["to"] + 30, 2.2):
            x, y, z, t = roadside(d, s * (6.6 + .5 * np.sin(d / 37)))
            if np.sin(d / 61 + s) > -.55 and free(x, y, 2): put("hedge", x, y, np.arctan2(t[1], t[0]), rng.uniform(.8, 1.05))
    print("hedges", len(rows["hedge"]))
    # Woodland: tight near the road, looser far away
    def scatter(step, lo, hi, prob, names, sz):
        gx, gy = np.meshgrid(np.arange(X0 + 20, X1 - 20, step), np.arange(-200, Y1 - 20, step)); x = gx.ravel() + rng.uniform(-.42, .42, gx.size) * step; y = gy.ravel() + rng.uniform(-.42, .42, gx.size) * step; rd = look("rd", x, y); ok = (rd > lo) & (rd < hi) & (rng.random(gx.size) < prob(x, y)) & (sample(h, x, y) > 2)
        for a, b in zip(x[ok], y[ok]):
            if free(a, b, 4): put(names[rng.integers(len(names))], a, b, rng.uniform(0, 6.28), rng.uniform(*sz))
    w = lambda x, y: look("woods", x, y) * 1.0
    scatter(7.5, 5.6, 110, lambda x, y: w(x, y) * .85, ["oak1", "oak2", "ash1", "ash2"], (.75, 1.25)); scatter(6, 6, 45, lambda x, y: w(x, y) * .35, ["hawthorn1", "hawthorn2"], (.6, 1.1))
    scatter(11, 110, 420, lambda x, y: w(x, y) * .9, ["oak1", "oak2", "ash1"], (.8, 1.3)); scatter(18, 420, 1800, lambda x, y: w(x, y) * .85, ["oak1", "oak2"], (1.0, 1.5))
    # Lone hawthorns and gorse on the downs, trees in gardens and by the river
    open_ = lambda x, y: (1 - look("farm", x, y)) * (1 - look("woods", x, y)) * (1 - look("village", x, y)) * (look("s", x, y) > 22) * (look("vd", x, y) > 26) * (look("rock", x, y) < .1) * (look("sand", x, y) < .1)
    clump = lambda x, y: np.clip(noise(x, y, 60, 77, 2) - .12, 0, 1)
    scatter(4.5, 8, 200, lambda x, y: open_(x, y) * clump(x, y) * 1.2 * (x > 1250) * np.where((look("side", x, y) < 0) & (x > 1300) & (x < 3100), .25, 1), ["gorse"], (.7, 1.6)); scatter(26, 14, 500, lambda x, y: open_(x, y) * .10, ["hawthorn1", "hawthorn2"], (.7, 1.15))
    scatter(15, 11, 120, lambda x, y: look("village", x, y) * .45 * (look("s", x, y) > 110), ["ash1", "oak2", "hawthorn1", "hawthorn2"], (.5, .85)); scatter(16, 12, 200, lambda x, y: (look("vd", x, y) > 16) * (look("vd", x, y) < 40) * (y > 300) * .3, ["ash1", "hawthorn2"], (.6, .95))
    # Sheep in small flocks
    flocks = 0
    while flocks < 34:
        d = rng.uniform(cl["from"] + 200, fm["to"]); x, y, _, _ = roadside(d, rng.uniform(16, 75) * rng.choice([-1, 1]))
        if look("woods", x, y) > .1 or look("s", x, y) < 40 or look("vd", x, y) < 40 or (look("farm", x, y) > .3 and look("crop", x, y) > 2): continue
        flocks += 1
        for _ in range(rng.integers(3, 10)):
            a, b = x + rng.normal(0, 9), y + rng.normal(0, 9)
            if look("rd", a, b) > 9 and look("s", a, b) > 32: put("sheep_grazing" if rng.random() < .7 else "sheep_standing", a, b, rng.uniform(0, 6.28), rng.uniform(.85, 1.1))


houses(); landmarks(); seafront(); country()
head, blob, off = {}, [], 0
for k, v in rows.items(): a = np.array(v, "<f4"); head[k] = [off, len(a)]; blob.append(a.tobytes()); off += a.size
json.dump(head, open(GEN / "places.json", "w")); open(GEN / "places.raw", "wb").write(b"".join(blob)); print({k: len(v) for k, v in rows.items()})
