"""Reads MakeHuman's body data (CC0) from the npm package `ara3d-data` and returns posed people.

Set ARA to the package's assets folder: npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz
"""
import gzip, json, os, struct, pathlib
import numpy as np

ARA = pathlib.Path(os.environ.get("ARA", "/tmp/npm/x/package/assets"))


def mhp(path):
    b = gzip.decompress((ARA / path).read_bytes())
    assert b[:4] == b"MHP1", path
    n = struct.unpack("<I", b[4:8])[0]
    head = json.loads(b[8:8 + n]); body = b[8 + n:]
    ty = {"Uint8Array": "u1", "Int8Array": "i1", "Uint16Array": "<u2", "Int16Array": "<i2", "Uint32Array": "<u4", "Int32Array": "<i4", "Float32Array": "<f4"}
    return head["meta"], {a["name"]: np.frombuffer(body, ty[a["type"]], a["length"], a["offset"]) for a in head["arrays"]}


def target(name):
    meta, a = mhp("web/targets/" + name.replace("/", "_", 1) + ".pack")
    return meta, a


def person(mix):
    """Base body plus weighted body-shape targets. Returns vertex positions in metres, facing -z (Godot forward)."""
    meta, a = mhp("base.pack"); v = a["positions"].reshape(-1, 3).astype(float).copy()
    for name, w in mix.items():
        tm, t = target(name); (off, n, scale) = next(iter(tm["targets"].values()))
        idx = np.cumsum(t["idx"][off:off + n].astype(np.int64))
        for k, ax in enumerate("xyz"):
            raw = t[ax + "lo"][off:off + n].astype(np.int32) | (t[ax + "hi"][off:off + n].astype(np.int32) << 8)
            np.add.at(v[:, k], idx, np.cumsum(raw.astype(np.uint16).astype(np.int16).astype(np.int64)).astype(np.uint16).astype(np.int16) * scale * w)
    v = v * 0.1 * [-1, 1, -1]
    return meta, a, v


class Pose:
    """Forward kinematics with 'point this bone that way' helpers, then linear blend skinning."""

    def __init__(self, meta, a, v):
        self.a, self.v = a, v
        self.names = [b["name"] for b in meta["bones"]]
        J = {k: v[i].mean(0) for k, i in meta["joints"].items()}
        self.head = {b["name"]: J[b["head"]] for b in meta["bones"]}; self.tail = {b["name"]: J[b["tail"]] for b in meta["bones"]}
        self.parent = {b["name"]: b["parent"] for b in meta["bones"]}
        self.rot = {n: np.eye(3) for n in self.names}  # extra world rotation about the bone's head

    def world(self, n):
        chain = []
        while n: chain.append(n); n = self.parent[n]
        M = np.eye(4)
        for b in reversed(chain):
            h = self.head[b]; L = np.eye(4); L[:3, :3] = self.rot[b]; L[:3, 3] = h - self.rot[b] @ h
            M = M @ L
        return M

    def at(self, n, end="head"):
        return (self.world(n) @ np.append(getattr(self, end)[n], 1))[:3]

    def turn(self, n, axis, deg):
        """Rotate about a world axis, whatever the parents have done."""
        P = self.world(self.parent[n])[:3, :3] if self.parent[n] else np.eye(3)
        self.rot[n] = P.T @ axis_rot(axis, np.radians(deg)) @ P @ self.rot[n]

    def aim(self, n, end_bone, end, target):
        p = self.at(n); cur = self.at(end_bone, end) - p; want = np.asarray(target) - p
        ax = np.cross(cur, want); s = np.linalg.norm(ax)
        if s > 1e-9: self.turn(n, ax / s, np.degrees(np.arctan2(s, cur @ want)))

    def skin(self, v=None):
        v = self.v if v is None else v; a = self.a
        W = np.array([self.world(n) for n in self.names]); o = a["wOff"].astype(int)
        vi = np.repeat(np.arange(len(o) - 1), np.diff(o)); b, w = a["wBone"], a["wVal"]
        h = np.column_stack([v, np.ones(len(v))]); out = np.zeros((len(v), 3)); tot = np.zeros(len(v))
        np.add.at(out, vi, np.einsum("nij,nj->ni", W[b], h[vi])[:, :3] * w[:, None]); np.add.at(tot, vi, w)
        return out / np.maximum(tot, 1e-9)[:, None]


def axis_rot(ax, t):
    x, y, z = np.asarray(ax, float) / np.linalg.norm(ax); c, s = np.cos(t), np.sin(t); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def two_bone(hip, foot, l1, l2, bend):
    """Middle joint of a two-bone chain bending towards `bend`."""
    d = foot - hip; L = min(np.linalg.norm(d), (l1 + l2) * 0.9995); d = d / np.linalg.norm(d)
    x = (l1 * l1 - l2 * l2 + L * L) / (2 * L); y = np.sqrt(max(l1 * l1 - x * x, 0)); b = bend - d * (bend @ d)
    return hip + d * x + b / np.linalg.norm(b) * y
