"""Makes public/models/body.bin: the human figure used for riders, runners and rowers in Ultra graphics.

The shape comes from MakeHuman's base mesh, which its authors released under CC0 (public domain),
as packaged in the npm package ara3d-data 1.4.0. To run it again:
    npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz
    python3 scripts/body/build_body.py package/assets
"""
import gzip, json, pathlib, struct, sys
import numpy as np

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parents[2] / "public/models/body.bin"
TYPES = {"Float32Array": "<f4", "Uint32Array": "<u4", "Uint16Array": "<u2", "Uint8Array": "u1", "Int16Array": "<i2"}
HEIGHT = 1.80


def load(path):
    b = gzip.decompress(path.read_bytes())
    n = struct.unpack("<I", b[4:8])[0]
    head = json.loads(b[8:8 + n])
    return head["meta"], {a["name"]: np.frombuffer(b, TYPES[a["type"]], a["length"], 8 + n + a["offset"]) for a in head["arrays"]}


meta, base = load(SRC / "base.pack")
pos = base["positions"].reshape(-1, 3).astype(float).copy()


def morph(name, amount):
    m, a = load(SRC / f"web/targets/{name}.pack")
    first, count, scale = next(iter(m["targets"].values()))
    idx = np.cumsum(a["idx"][:count].astype(int))
    for k, c in enumerate("xyz"):
        step = a[c + "lo"].astype(np.uint16) | (a[c + "hi"].astype(np.uint16) << 8)  # differences, 16-bit
        pos[idx, k] += np.cumsum(step[:count], dtype=np.uint16).astype(np.int16) * scale * amount


# A lean, fit adult.
morph("macrodetails_caucasian-male-young", 1.0)
morph("macrodetails_universal-male-young-averagemuscle-minweight", 0.45)
morph("macrodetails_universal-male-young-maxmuscle-averageweight", 0.55)

joint = {k: pos[v].mean(0) for k, v in meta["joints"].items()}
faces = base["faceVerts"].reshape(-1, 4)
used = np.unique(faces)

# Metres, feet on the ground, facing -Z like the bike.
lo, hi = pos[used, 1].min(), pos[used, 1].max()
S = HEIGHT / (hi - lo)
fix = lambda p: np.stack([-p[..., 0] * S, (p[..., 1] - lo) * S, -p[..., 2] * S], -1)
pos, joint = fix(pos), {k: fix(v) for k, v in joint.items()}

BONES = ["pelvis", "spine", "chest", "neck", "head"] + [f"{b}.{s}" for s in "LR" for b in ("upperarm", "forearm", "hand", "fingers", "tips", "thigh", "shin", "foot")]
START = {"root": "pelvis", "spine05": "pelvis", "spine04": "spine", "spine03": "spine", "spine02": "chest", "spine01": "chest", "neck01": "neck", "head": "head"}
for s in "LR":
    START |= {f"pelvis.{s}": "pelvis", f"clavicle.{s}": "chest", f"shoulder01.{s}": "chest", f"upperarm01.{s}": f"upperarm.{s}", f"lowerarm01.{s}": f"forearm.{s}", f"wrist.{s}": f"hand.{s}",
              f"upperleg01.{s}": f"thigh.{s}", f"lowerleg01.{s}": f"shin.{s}", f"foot.{s}": f"foot.{s}"}
    START |= {f"finger{i}-2.{s}": f"fingers.{s}" for i in range(2, 6)} | {f"finger{i}-3.{s}": f"tips.{s}" for i in range(2, 6)}
info = {b["name"]: b for b in meta["bones"]}


def group(name):
    while name not in START:
        name = info[name]["parent"]
    return BONES.index(START[name])


to_group = np.array([group(b["name"]) for b in meta["bones"]])
head = lambda b: joint[info[b]["head"]]
tail = lambda b: joint[info[b]["tail"]]
J = {"hips": (head("upperleg01.L") + head("upperleg01.R")) / 2, "spine": head("spine04"), "chest": head("spine02"), "neck": head("neck01"), "head": head("head"), "top": tail("head")}
for s in "LR":
    J |= {f"shoulder.{s}": head(f"upperarm01.{s}"), f"elbow.{s}": head(f"lowerarm01.{s}"), f"wrist.{s}": head(f"wrist.{s}"), f"hip.{s}": head(f"upperleg01.{s}"), f"knee.{s}": head(f"lowerleg01.{s}"),
          f"ankle.{s}": head(f"foot.{s}"), f"toe.{s}": tail(f"foot.{s}"), f"knuckle.{s}": np.mean([head(f"finger{i}-2.{s}") for i in range(2, 6)], 0),
          f"bend.{s}": np.mean([head(f"finger{i}-3.{s}") for i in range(2, 6)], 0),
          f"knuckleIn.{s}": head(f"finger2-2.{s}"), f"knuckleOut.{s}": head(f"finger5-2.{s}")}

# Weights, merged onto our smaller set of bones, four strongest each.
W = np.zeros((len(pos), len(BONES)))
owner = np.repeat(np.arange(len(pos)), np.diff(base["wOff"]))
np.add.at(W, (owner, to_group[base["wBone"]]), base["wVal"])

# Only the body itself is kept, not MakeHuman's hidden helper shapes.
remap = np.full(len(pos), -1); remap[used] = np.arange(len(used))
faces, P, W = remap[faces], pos[used], W[used]
edges = np.unique(np.sort(np.concatenate([faces[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0)
edges = edges[edges[:, 0] != edges[:, 1]]


def spread(v):
    out, n = np.zeros_like(v), np.zeros(len(v))
    for a, b in ((0, 1), (1, 0)):
        np.add.at(out, edges[:, a], v[edges[:, b]]); np.add.at(n, edges[:, a], 1)
    return out / np.maximum(n, 1).reshape((-1,) + (1,) * (v.ndim - 1))


def normals(p):
    n = np.zeros_like(p); a, b, c, d = (p[faces[:, i]] for i in range(4)); f = np.cross(c - a, d - b)
    for i in range(4): np.add.at(n, faces[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


# Softer joints, and stretchy cloth over the body and limbs: smoothed out, then lifted off the skin.
for _ in range(3): W = 0.5 * W + 0.5 * spread(W)
bare = sum(W[:, BONES.index(b)] for b in ["head", "hand.L", "hand.R", "fingers.L", "fingers.R", "tips.L", "tips.R"]) + 0.5 * W[:, BONES.index("neck")]
cloth = np.clip(1 - 1.6 * bare, 0, 1)[:, None]
q = P.copy()
for i in range(26): q = q + cloth * (0.5 if i % 2 == 0 else -0.51) * (spread(q) - q)
P = q + normals(q) * cloth * 0.004
# Feet are drawn in a little so they fit inside the shoes (which are separate shapes).
for s in "LR":
    k = np.clip(1.4 * W[:, BONES.index(f"foot.{s}")] - 0.2, 0, 1)[:, None]
    mid = np.stack([np.full(len(P), J[f"ankle.{s}"][0]), np.full(len(P), 0.034), np.clip(P[:, 2], -0.19, 0.01)], 1)
    P = P + k * 0.3 * (mid - P)

# How far along the arm and leg each point is (0 shoulder or hip, 1 elbow or knee, 2 wrist or ankle), for sleeves and hems.
arm, leg = np.zeros(len(P)), np.zeros(len(P))
for s in "LR":
    for out, chain, bones in ((arm, ("shoulder", "elbow", "wrist"), ("upperarm", "forearm", "hand", "fingers", "tips")), (leg, ("hip", "knee", "ankle"), ("thigh", "shin", "foot"))):
        a, b, c = (J[f"{n}.{s}"] for n in chain); mine = sum(W[:, BONES.index(f"{n}.{s}")] for n in bones)
        t1 = (P - a) @ (b - a) / ((b - a) @ (b - a)); t2 = (P - b) @ (c - b) / ((c - b) @ (c - b))
        # Fades in from the body so that colours meet in a clean line.
        out += np.where(t1 < 1, np.maximum(t1, 0), 1 + np.maximum(t2, 0)) * np.clip((mine - 0.12) / 0.4, 0, 1)

top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); w /= w.sum(1, keepdims=True)
w8 = np.floor(w * 255).astype(int); w8[:, 0] += 255 - w8.sum(1)
tris = np.concatenate([faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]])
parts = [("position", (P * 10000).round().astype("<i2")), ("limb", (np.stack([arm, leg], 1) * 8000).clip(0, 32000).round().astype("<i2")), ("index", tris.astype("<u2")), ("skinIndex", top.astype("u1")), ("skinWeight", w8.astype("u1"))]
arrays, blob = {}, b""
for name, a in parts:
    arrays[name] = [len(blob), a.size]; blob += a.tobytes(); blob += b"\0" * (-len(blob) % 4)
header = json.dumps({"vertices": len(P), "bones": BONES, "joints": {k: [round(float(x), 5) for x in v] for k, v in J.items()}, "arrays": arrays}, separators=(",", ":")).encode()
header += b" " * (-(len(header) + 4) % 4)
OUT.write_bytes(struct.pack("<I", len(header)) + header + blob)
print(len(P), "points,", len(tris), "triangles,", OUT.stat().st_size, "bytes")
for k in ("hips", "hip.L", "knee.L", "ankle.L", "toe.L", "chest", "shoulder.L", "elbow.L", "wrist.L", "knuckle.L", "neck", "head", "top"): print(k, J[k].round(3))
