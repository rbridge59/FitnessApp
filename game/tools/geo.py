"""Small modelling helpers. All shapes are dicts of pos, nrm, uv, col, idx in Godot axes (y up, clockwise front faces)."""
import numpy as np
from pack import normals


def mesh(pos, tris, uv=None, col=None, flip=False, nrm=None):
    pos = np.asarray(pos, float); tris = np.asarray(tris, int).reshape(-1, 3)
    if flip: tris = tris[:, ::-1]
    return {"pos": pos, "idx": tris.ravel(), "nrm": normals(pos, tris.ravel()) if nrm is None else nrm,
            "uv": np.zeros((len(pos), 2)) if uv is None else np.asarray(uv, float),
            "col": np.ones((len(pos), 4)) if col is None else np.broadcast_to(np.asarray(col, float), (len(pos), 4)).copy()}


def join(ms):
    ms = [m for m in ms if m is not None and len(m["pos"])]; off = 0; out = {k: [] for k in ("pos", "nrm", "uv", "col", "idx")}
    for m in ms:
        for k in ("pos", "nrm", "uv", "col"): out[k].append(m[k])
        out["idx"].append(m["idx"] + off); off += len(m["pos"])
    return {k: np.concatenate(v) for k, v in out.items()}


def tint(m, *rgb): m["col"][:, :3] = rgb; return m


def move(m, t=(0, 0, 0), yaw=0.0, scale=1.0, rot=None):
    c, s = np.cos(yaw), np.sin(yaw)
    r = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]) if rot is None else np.asarray(rot, float)
    out = dict(m); sc = np.broadcast_to(np.asarray(scale, float), 3)
    out["pos"] = (m["pos"] * sc) @ r.T + np.asarray(t, float); n = (m["nrm"] / sc) @ r.T
    out["nrm"] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    out["col"] = m["col"].copy(); out["idx"] = m["idx"].copy()
    return out


def grid(P, closed_u=False, closed_v=False, uv=None, flip=False, col=None):
    """Surface through a (rows, cols, 3) array of points."""
    P = np.asarray(P, float); n, m = P.shape[:2]; k = np.arange(n * m).reshape(n, m)
    if closed_v: k = np.hstack([k, k[:, :1]])
    if closed_u: k = np.vstack([k, k[:1]])
    a, b, c, d = k[:-1, :-1].ravel(), k[:-1, 1:].ravel(), k[1:, :-1].ravel(), k[1:, 1:].ravel()
    if uv is None: uv = np.dstack(np.meshgrid(np.linspace(0, 1, m), np.linspace(0, 1, n))).reshape(-1, 2)
    return mesh(P.reshape(-1, 3), np.column_stack([a, b, c, b, d, c]), uv, col, flip)


def tube(path, r, sides=12, squash=None, up=(1, 0, 0), caps=True, col=None):
    """Sweep an ellipse along a path. r: radius per point; squash: (across, along-up) multipliers per point."""
    p = np.asarray(path, float); n = len(p); r = np.broadcast_to(np.asarray(r, float), (n,))
    sq = np.ones((n, 2)) if squash is None else np.broadcast_to(np.asarray(squash, float), (n, 2))
    t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
    rings = []; u = np.asarray(up, float)
    for i in range(n):
        a = u - t[i] * (u @ t[i])
        if np.linalg.norm(a) < 1e-4: a = np.cross(t[i], (0.3, 0.9, 0.2))
        a /= np.linalg.norm(a); b = np.cross(t[i], a); u = a
        th = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        rings.append(p[i] + r[i] * (np.cos(th)[:, None] * a * sq[i, 0] + np.sin(th)[:, None] * b * sq[i, 1]))
    if caps: rings = [np.repeat(p[:1], sides, 0)] + rings + [np.repeat(p[-1:], sides, 0)]
    return grid(np.array(rings), closed_v=True, col=col, flip=True)


def lathe(prof, sides=24, axis="y", col=None):
    """Spin (radius, height) points about an axis."""
    pr = np.asarray(prof, float); th = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    P = np.stack([pr[:, 0:1] * np.cos(th), np.repeat(pr[:, 1:2], sides, 1), pr[:, 0:1] * np.sin(th)], 2)
    if axis == "x": P = P[..., [1, 0, 2]] * [1, -1, 1]
    if axis == "z": P = P[..., [0, 2, 1]] * [1, 1, -1]
    return grid(P, closed_v=True, col=col)


def box(size, at=(0, 0, 0), col=None, uvscale=1.0):
    """Flat-shaded box with its base centred on `at`, UVs in metres."""
    sx, sy, sz = np.asarray(size, float) / 2; V, U, T = [], [], []
    for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)):
        h = np.array([sx, sy, sz]); o = [i for i in range(3) if i != ax]
        # keep v vertical on walls
        a, b = (o[0], o[1]) if ax == 2 else (2, 1) if ax == 0 else (0, 2)
        for ca, cb in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = np.zeros(3); p[ax] = s * h[ax]; p[a] = ca * h[a]; p[b] = cb * h[b]
            V.append(p); U.append((p[a] * uvscale, -p[b] * uvscale))
        n = np.zeros(3); n[ax] = s; q = V[-4:]; k = len(V) - 4
        good = np.cross(q[1] - q[0], q[2] - q[0]) @ n < 0
        T += [(k, k + 1, k + 2), (k, k + 2, k + 3)] if good else [(k, k + 2, k + 1), (k, k + 3, k + 2)]
    m = mesh(np.array(V) + [0, sy, 0], T, U, col); m["pos"] += np.asarray(at, float); return m


def flat(m):
    """Split vertices so every triangle gets its own hard-edged normal."""
    i = m["idx"]; pos = m["pos"][i]
    return mesh(pos, np.arange(len(i)), m["uv"][i], m["col"][i])


def poly(pts, uv=None, col=None, facing=None):
    """Flat convex polygon; `facing` picks which side is the front."""
    p = np.asarray(pts, float); t = [(0, i, i + 1) for i in range(1, len(p) - 1)]
    n = np.cross(p[1] - p[0], p[2] - p[0])
    if facing is not None and n @ np.asarray(facing, float) > 0: t = [x[::-1] for x in t]
    if uv is None:
        n = n / np.linalg.norm(n); a = np.cross((0, 1, 0), n); a = np.array([1., 0, 0]) if np.linalg.norm(a) < 1e-3 else a / np.linalg.norm(a)
        b = np.cross(n, a); uv = np.column_stack([p @ a, -(p @ b)])
    return mesh(p, t, uv, col)


def surface(field, lo, hi, step, col=None):
    """Mesh the zero level of a distance function f(x, y, z)."""
    from skimage.measure import marching_cubes
    ax = [np.arange(a, b + step, step) for a, b in zip(lo, hi)]
    v, t, _, _ = marching_cubes(field(*np.meshgrid(*ax, indexing="ij")), 0, spacing=(step,) * 3)
    m = mesh(v + lo, t, None, col)
    # Outward is where the field grows; flip if the winding came out the other way.
    p = m["pos"][:50]; q = p + m["nrm"][:50] * step
    if (field(*q.T) - field(*p.T)).mean() < 0: m = mesh(v + lo, t[:, ::-1], None, col)
    return m
