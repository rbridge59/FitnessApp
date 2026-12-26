"""Tiny binary mesh format read by game/scripts/pack.gd, plus shared helpers.

File: uint32 header length, JSON header, then raw arrays. Header: {"meshes": [{name, material, arrays: {pos: [offset, count], ...}}]}.
Positions are already in Godot axes: x east, y up, z south.
"""
import json, struct, pathlib
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
GEN = ROOT / "game/gen"
GEN.mkdir(exist_ok=True)
WIDTH = {"pos": 3, "nrm": 3, "uv": 2, "uv2": 2, "col": 4, "bones": 4, "weights": 4, "idx": 1}


def write(path, meshes):
    head, blobs, off = [], [], 0
    for m in meshes:
        arrays = {}
        for key in WIDTH:
            if m.get(key) is None:
                continue
            a = np.ascontiguousarray(m[key], dtype=np.int32 if key in ("idx", "bones") else np.float32).ravel()
            arrays[key] = [off, int(a.size)]
            b = a.tobytes(); blobs.append(b); off += len(b)
        head.append({"name": m["name"], "material": m["material"], "arrays": arrays, **m.get("extra", {})})
    h = json.dumps({"meshes": head}).encode()
    h += b" " * (-len(h) % 4)
    with open(GEN / path, "wb") as f:
        f.write(struct.pack("<I", len(h))); f.write(h)
        for b in blobs: f.write(b)
    print(path, len(meshes), "meshes", round(off / 1e6, 1), "MB", sum(m["pos"].shape[0] for m in meshes), "verts")


def normals(pos, idx):
    t = pos[idx.reshape(-1, 3)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    out = np.zeros_like(pos)
    for k in range(3): np.add.at(out, idx.reshape(-1, 3)[:, k], n)
    # Godot's front faces are clockwise, so the outward normal is the negated cross product.
    return -out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)


def noise(x, y, scale, seed, octaves=4, gain=0.5):
    """Smooth value noise in about -1..1 for arrays of coordinates."""
    out = np.zeros(np.broadcast(x, y).shape, np.float32); amp, tot = 1.0, 0.0
    rng = np.random.default_rng(seed)
    for o in range(octaves):
        g = rng.random((256, 256)).astype(np.float32) * 2 - 1
        u, v = x / scale + 17.3 * o, y / scale + 9.1 * o
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        fu, fv = u - i, v - j
        fu = fu * fu * fu * (fu * (fu * 6 - 15) + 10); fv = fv * fv * fv * (fv * (fv * 6 - 15) + 10)
        a, b, c, d = g[i % 256, j % 256], g[(i + 1) % 256, j % 256], g[i % 256, (j + 1) % 256], g[(i + 1) % 256, (j + 1) % 256]
        out += amp * ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv).astype(np.float32)
        tot += amp; amp *= gain; scale /= 2.03
    return out / tot * 1.6


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def load_route():
    return json.load(open(ROOT / "shared/routes/british-coast.json"))
