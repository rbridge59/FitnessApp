"""Shapes the land around the shared route: height map, ground colours and masks, road and terrain meshes."""
import json
import numpy as np
from scipy.interpolate import RBFInterpolator, CubicSpline
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw
from pack import GEN, load_route, noise, normals, smooth, write

R = load_route()
P = np.array([[p["x"], p["y"], p["z"], p["d"]] for p in R["points"]])
LEN = R["lengthM"]
X0, X1, Y0, Y1, S = -1800, 4600, -1500, 2700, 2.0  # map area and metres per cell
W, H = int((X1 - X0) / S), int((Y1 - Y0) / S)
gx = (X0 + (np.arange(W) + 0.5) * S).astype(np.float32)
gy = (Y0 + (np.arange(H) + 0.5) * S).astype(np.float32)
X, Y = np.meshgrid(gx, gy)  # rows run south to north
ROAD_HALF = R["roadWidthM"] / 2

# A fine, smooth centreline that everything else is built on.
_wrap = lambda k: np.append(P[:-1, k], P[0, k])
cs = [CubicSpline(P[:, 3], _wrap(k), bc_type="periodic") for k in range(3)]
D = np.linspace(0, LEN, int(LEN / 2) + 1)
C = np.column_stack([c(D) for c in cs])
T = np.column_stack([c(D, 1) for c in cs[:2]]); T /= np.linalg.norm(T, axis=1, keepdims=True)
N = np.column_stack([-T[:, 1], T[:, 0]])  # to the left of travel


def zone_weight(d, name, soft=60):
    z = next(z for z in R["zones"] if z["type"] == name)
    a, b = z["from"], z["to"] if z["to"] > z["from"] else z["to"] + LEN
    d = np.asarray(d)
    best = np.zeros(d.shape)
    for k in (-LEN, 0, LEN):
        best = np.maximum(best, smooth(a - soft, a + soft, d + k) * (1 - smooth(b - soft, b + soft, d + k)))
    return best


def coast_distance(X, Y, coast):
    """Signed distance to the coastline, positive on land."""
    pts = np.vstack([np.column_stack([np.linspace(a[0], b[0], 20, False), np.linspace(a[1], b[1], 20, False)]) for a, b in zip(coast[:-1], coast[1:])])
    d, _ = cKDTree(pts).query(np.column_stack([X.ravel(), Y.ravel()]), workers=-1)
    line = np.interp(X.ravel(), coast[:, 0], coast[:, 1])
    return np.where(Y.ravel() > line, d, -d).reshape(X.shape).astype(np.float32)


coast = np.array(R["coastline"])
river = np.array(R["river"]["path"])
river_pts = np.vstack([np.column_stack([np.linspace(a[0], b[0], 12, False), np.linspace(a[1], b[1], 12, False)]) for a, b in zip(river[:-1], river[1:])])

# Broad land shape: passes through the road, with hills placed where the road doesn't go.
ctrl = [(x, y, z) for x, y, z, _ in P[::9]]
hills = [(-1800, 1500, 60), (-1500, 400, 30), (-1700, -100, 14), (-900, 1300, 62), (-300, 1500, 70), (500, 1700, 74), (1300, 1900, 86), (1900, 1900, 34),
         (3000, 1700, 78), (3900, 1500, 92), (4500, 700, 74), (4500, 2400, 118), (3800, 400, 60), (3700, 2600, 125), (2700, 2500, 70), (1500, 2700, 110),
         (0, 2700, 105), (-1800, 2700, 95), (2300, 400, 58), (1850, 250, 48), (2650, 480, 60), (2500, 750, 38), (700, 560, 17), (250, 430, 12), (1400, 850, 24),
         (900, 850, 30), (4600, 100, 45), (2180, 2700, 20), (3300, 1200, 60), (2300, 2300, 16), (2500, -330, 64), (2150, -260, 53), (1700, -120, 32), (2790, -340, 68), (3000, -280, 60), (3400, -100, 50), (1400, -40, 14)]
rbf = RBFInterpolator(np.array([c[:2] for c in ctrl + hills], float), np.array([c[2] for c in ctrl + hills], float), kernel="linear", neighbors=60, smoothing=3)


def base_land(X, Y, coarse=25):
    xs = np.arange(X.min() - coarse, X.max() + 2 * coarse, coarse); ys = np.arange(Y.min() - coarse, Y.max() + 2 * coarse, coarse)
    A, B = np.meshgrid(xs, ys)
    h = gaussian_filter(rbf(np.column_stack([A.ravel(), B.ravel()])).reshape(A.shape), 2.2)
    return map_coordinates(h, [(Y - ys[0]) / coarse, (X - xs[0]) / coarse], order=3, mode="nearest").astype(np.float32)


def shore(h, s, X, Y):
    """Cut the land off at the sea: chalk cliffs in the middle, shelving beach elsewhere."""
    cliff = smooth(1230, 1480, X) * (1 - smooth(3650, 4300, X))
    wob = noise(X, Y, 70, 5, 3) * 9 + noise(X, Y, 16, 6, 3) * 3.0
    sc = s + wob * cliff
    beach = np.where(s > 0, 0.055 * s + 0.00035 * s * s, 0.03 * s)
    ledge = np.where(sc > 0, 1.2 + np.clip(sc / 9, 0, 1) ** 0.75 * 95 + np.maximum(sc - 9, 0) * 4, np.maximum(1.2 + sc * 0.09, sc * 0.05))
    cut = beach * (1 - cliff) + ledge * cliff
    out = np.minimum(h, cut)
    return np.where(s > -6, out, np.minimum(cut, -0.2)), cliff


def main():
    s = coast_distance(X, Y, coast)
    q = np.column_stack([X.ravel(), Y.ravel()])
    rd, ri = cKDTree(C[:, :2]).query(q, workers=-1)
    rd = rd.reshape(X.shape).astype(np.float32); ri = ri.reshape(X.shape)
    side = ((X - C[ri, 0]) * N[ri, 0] + (Y - C[ri, 1]) * N[ri, 1])
    vd = cKDTree(river_pts).query(q, workers=-1)[0].reshape(X.shape).astype(np.float32)

    h = base_land(X, Y)
    away = smooth(8, 160, rd)
    h += away * (noise(X, Y, 420, 1, 4) * 9 + noise(X, Y, 60, 2, 3) * 1.2)
    h, cliff = shore(h, s, X, Y)
    # River valley: a tidal channel with mud banks and a flat flood plain.
    flat = 1.3 + 0.35 * noise(X, Y, 40, 3, 3)
    h = np.where(s > -40, h * smooth(14, 210, vd) + flat * (1 - smooth(14, 210, vd)), h)
    chan = smooth(5, 15, vd + noise(X, Y, 30, 4, 2) * 2)
    h = np.where(vd < 40, np.minimum(h, -2.2 + chan * 40), h)
    # Road bed: level with the road, then easing back to the land. Skipped where a bridge spans the river.
    bridge = np.zeros(X.shape, np.float32)
    for b in R["bridges"]:
        dd = np.abs(D[ri] - b["d"]); dd = np.minimum(dd, LEN - dd)
        bridge = np.maximum(bridge, 1 - smooth(b["lengthM"] / 2 - 3, b["lengthM"] / 2 + 1, dd))
    zr = C[ri, 2]
    w = (1 - smooth(6.2, 26 + 10 * cliff, rd)) * (1 - bridge)
    h = h * (1 - w) + (zr - 0.07) * w
    core = (rd < 6) & (bridge < 0.01)
    h = np.where(core, zr - 0.07 - 0.10 * smooth(3.0, 3.6, rd) * (1 - smooth(4.4, 6, rd)), h).astype(np.float32)

    # Ground cover. Fields are jittered cells; their edges become hedges.
    slope = np.hypot(*np.gradient(h, S))
    rng = np.random.default_rng(11)
    wx, wy = X + noise(X, Y, 300, 21, 2) * 30, Y + noise(X, Y, 300, 22, 2) * 30
    cell = 185
    ii, jj = np.meshgrid(np.arange(-14, 30), np.arange(-12, 20))
    seeds = np.column_stack([ii.ravel(), jj.ravel()]) * cell + rng.uniform(-60, 60, (ii.size, 2))
    fd, fi = cKDTree(seeds).query(np.column_stack([wx.ravel(), wy.ravel()]), k=2, workers=-1)
    fid = fi[:, 0].reshape(X.shape); edge = (fd[:, 1] - fd[:, 0]).reshape(X.shape).astype(np.float32)
    zd = D[ri]
    woods = np.clip(zone_weight(zd, "woods", 120) * (1 - smooth(120, 420, rd)) + (noise(X, Y, 330, 31, 3) > 0.42) * smooth(300, 420, s) * (rd > 160), 0, 1)
    woods *= smooth(30, 60, vd) * (slope < 0.6)
    village = zone_weight(zd, "village", 40) * (1 - smooth(110, 170, rd)) * (s > 20)
    farm = smooth(220, 420, s) * (1 - woods) * (1 - village) * smooth(60, 120, vd) * (h > 3)
    downs = 1 - farm
    crops = np.array([[.30, .40, .13], [.36, .45, .16], [.25, .36, .11], [.62, .54, .26], [.70, .62, .15], [.38, .29, .19], [.33, .44, .18]])
    pick = rng.choice(7, len(seeds), p=[.25, .2, .18, .12, .06, .07, .12])
    col = np.zeros(X.shape + (3,), np.float32)
    turf = np.array([.315, .385, .135]) * np.ones(3)
    v1 = noise(X, Y, 120, 41, 4)[..., None]; v2 = noise(X, Y, 14, 42, 3)[..., None]
    base = turf * (1 + 0.16 * v1 + 0.08 * v2) + np.array([.05, .02, -.01]) * np.clip(v1, 0, 1)
    fcol = crops[pick[fid]] * (1 + 0.06 * v2)
    # Tractor lines in the crop fields.
    ang = rng.uniform(0, np.pi, len(seeds))[fid]
    rows = np.sin((X * np.cos(ang) + Y * np.sin(ang)) * 2 * np.pi / 14)
    fcol = fcol * (1 - 0.13 * (rows > 0.93)[..., None] * (pick[fid] >= 3)[..., None])
    col = base * (1 - farm[..., None]) + fcol * farm[..., None]
    col = col * (1 - woods[..., None]) + np.array([.19, .23, .10]) * (1 + .2 * v2) * woods[..., None]
    sand = np.clip((1 - smooth(1.8, 3.4, h + 0.5 * v2[..., 0])) * (s < 140) * (1 - cliff * 0.6), 0, 1) + (h < 0.6)
    sand = np.clip(sand, 0, 1)
    rock = smooth(0.75, 1.25, slope) * (s < 90) * smooth(1000, 1400, X)
    grassy = np.clip(1 - sand - rock - woods * 0.45 - village * 0.0, 0, 1) * (rd > 3.75) * (1 - farm * (pick[fid] >= 3))
    paved = np.maximum(zone_weight(zd, "village", 5), zone_weight(zd, "beach", 5) * (1 - zone_weight(zd, "cliffs", 180)))
    grassy = grassy * (1 - (paved > .3) * (rd < 6.0))
    tall = smooth(3.7, 5.2, rd) * (1 - smooth(6, 11, rd)) + farm * (1 - smooth(2, 7, edge)) + downs * 0.25 * (noise(X, Y, 25, 51, 2) > 0.2)
    tall *= 1 - 0.6 * village
    tall = np.maximum(tall, woods * 0.45)

    Image.fromarray((np.clip(col, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(GEN / "ground_colour.png.bin", "PNG")
    mask = np.dstack([sand, rock, np.clip(grassy, 0, 1), np.clip(tall, 0, 1)])
    Image.fromarray((mask * 255).astype(np.uint8), "RGBA").save(GEN / "ground_mask.png.bin", "PNG")
    h.astype("<f4").tofile(GEN / "height.raw")
    np.savez_compressed("/tmp/terrain_maps.npz", h=h, s=s, rd=rd.astype("f2"), vd=vd.astype("f2"), edge=edge.astype("f2"), farm=farm.astype("f2"), woods=woods.astype("f2"),
                        village=village.astype("f2"), sand=sand.astype("f2"), rock=rock.astype("f2"), slope=slope.astype("f2"), side=side.astype("f2"), ri=ri.astype("i4"), crop=pick[fid].astype("i1"), bridge=bridge)
    json.dump({"x0": X0, "x1": X1, "y0": Y0, "y1": Y1, "cell": S, "w": W, "h": H}, open(GEN / "terrain.json", "w"))
    meshes(h, rd)
    far_land()
    road()


def sample(h, x, y):
    return map_coordinates(h, [(y - Y0) / S - 0.5, (x - X0) / S - 0.5], order=1, mode="nearest")


def grid_mesh(name, xs, ys, hf, skirt):
    A, B = np.meshgrid(xs, ys); Z = hf(A, B); n, m = A.shape
    # A skirt hides the small cracks between tiles of different detail.
    A = np.pad(A, 1, "edge"); B = np.pad(B, 1, "edge"); Z = np.pad(Z, 1, "edge")
    e = 1.0
    gxh = (hf(A + e, B) - hf(A - e, B)) / (2 * e); gyh = (hf(A, B + e) - hf(A, B - e)) / (2 * e)
    Z[0] -= skirt; Z[-1] -= skirt; Z[1:-1, 0] -= skirt; Z[1:-1, -1] -= skirt
    pos = np.column_stack([A.ravel(), Z.ravel(), -B.ravel()])
    nr = np.column_stack([-gxh.ravel(), np.ones(A.size), gyh.ravel()]); nr /= np.linalg.norm(nr, axis=1, keepdims=True)
    k = np.arange(A.size).reshape(A.shape)
    a, b, c, d = k[:-1, :-1].ravel(), k[:-1, 1:].ravel(), k[1:, :-1].ravel(), k[1:, 1:].ravel()
    idx = np.column_stack([a, c, b, b, c, d]).ravel()
    return {"name": name, "material": "terrain", "pos": pos, "nrm": nr, "idx": idx}


def meshes(h, rd):
    out = []; tile = 100
    hf = lambda a, b: sample(h, a, b)
    for x in range(X0, X1, tile):
        for y in range(Y0, Y1, tile):
            i, j = int((x - X0) / S), int((y - Y0) / S); n = int(tile / S)
            if h[j:j + n, i:i + n].max() < -9: continue
            near = rd[j:j + n, i:i + n].min(); rough = np.ptp(h[j:j + n, i:i + n])
            step = 2 if near < 45 or (rough > 28 and near < 900) else 4 if near < 220 else 10 if near < 700 else 20
            out.append(grid_mesh(f"t{x}_{y}", np.arange(x, x + tile + 0.1, step), np.arange(y, y + tile + 0.1, step), hf, 0.4 if step < 5 else 3))
    write("terrain.bin", out)


def far_land():
    """Low-detail hills out to the horizon."""
    def hf(a, b):
        s = coast_distance(a, b, coast)
        inland = base_land(np.clip(a, X0, X1), np.clip(b, Y0, Y1), 50)
        out = np.maximum(np.maximum(X0 - a, a - X1), np.maximum(b - Y1, 0)).clip(0)
        hh = inland + smooth(0, 3000, out) * (55 + 75 * noise(a, b, 2600, 61, 4)) + noise(a, b, 700, 62, 3) * 14 * smooth(0, 600, out)
        return shore(np.maximum(hh, 6), s, a, b)[0]
    big = np.arange(-9000, 12001, 100)
    out = []
    for x0, x1, y0, y1 in ((-9000, X0, -1500, 10000), (X1, 12000, -1500, 10000), (X0, X1, Y1, 10000)):
        out.append(grid_mesh("far", np.arange(x0, x1 + 1, 50), np.arange(y0, y1 + 1, 50), hf, 6))
        out[-1]["material"] = "far"
    write("far.bin", out)


def ribbon(name, material, offs, lift, d0=0, d1=None, uvx=None, flat=None):
    """A strip that follows the road; offs are metres left of centre, right to left."""
    d1 = LEN if d1 is None else d1
    dd = np.linspace(d0, d1, max(2, int((d1 - d0) / 2) + 1)); w = np.mod(dd, LEN)
    c = np.column_stack([f(w) for f in cs]); t = np.column_stack([f(w, 1) for f in cs[:2]]); t /= np.linalg.norm(t, axis=1, keepdims=True)
    nn = np.column_stack([-t[:, 1], t[:, 0]]); m = len(offs)
    o = np.array(offs); l = np.broadcast_to(np.array(lift, float), (m,))
    x = c[:, 0:1] + nn[:, 0:1] * o; y = c[:, 1:2] + nn[:, 1:2] * o; z = c[:, 2:3] + l
    pos = np.column_stack([x.ravel(), z.ravel(), -y.ravel()])
    uv = np.column_stack([np.tile(o if uvx is None else uvx, len(dd)), np.repeat(dd, m)])
    k = np.arange(len(dd) * m).reshape(len(dd), m)
    a, b, cc, d = k[:-1, :-1].ravel(), k[:-1, 1:].ravel(), k[1:, :-1].ravel(), k[1:, 1:].ravel()
    idx = np.column_stack([a, b, cc, b, d, cc]).ravel()
    return {"name": name, "material": material, "pos": pos, "nrm": normals(pos, idx), "uv": uv, "idx": idx}


def road():
    h = ROAD_HALF; out = []
    for d0 in np.arange(0, LEN, 200):
        d1 = min(d0 + 200, LEN)
        out.append(ribbon("road", "road", [-h, -h * .5, 0, h * .5, h], [-.05, 0.0, .035, 0.0, -.05], d0, d1))
    # Pavements and kerbs through the village and along the sea front.
    v0 = next(z["from"] for z in R["zones"] if z["type"] == "village"); b1 = next(z["to"] for z in R["zones"] if z["type"] == "beach")
    for d0 in np.arange(v0, LEN + b1 - 170, 200):
        d1 = min(d0 + 200, LEN + b1 - 170)
        for sgn in (1, -1):
            prof = [(h, -.06), (h, .10), (h + .14, .11), (h + .14, .105), (h + 2.0, .12), (h + 2.05, -.5)]
            if sgn < 0: prof = [(-a, b) for a, b in prof][::-1]
            out.append(ribbon("pavement", "pavement", [p[0] for p in prof], [p[1] for p in prof], d0, d1))
    write("road.bin", out)


if __name__ == "__main__":
    main()
