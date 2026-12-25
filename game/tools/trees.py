"""Turns the branches grown by trees_blender.py into three levels of detail with leaf cards."""
import sys
import numpy as np
from pack import write
from geo import mesh

Z = np.load(sys.argv[1] if len(sys.argv) > 1 else "/tmp/trees.npz"); AX = lambda v: np.column_stack([v[:, 0], v[:, 2], -v[:, 1]])


def cards(tips, n, size, col, seed, up=.25):
    """Pairs of crossed leaf cards at twig ends, lit as one soft rounded crown."""
    rng = np.random.default_rng(seed); pick = tips[rng.permutation(len(tips))[:n]]; p, d = AX(pick[:, :3]), AX(pick[:, 3:])
    mid = np.median(p, 0); ext = np.percentile(np.abs(p - mid), 90, 0) + .3; P, N, U, C, T = [], [], [], [], []
    for i in range(len(p)):
        out = (p[i] - mid) / ext; depth = min(1., np.linalg.norm(out)); o = out / (np.linalg.norm(out) + 1e-6)
        g = d[i] * .6 + o * .7 + [0, up, 0] + rng.normal(0, .35, 3); g /= np.linalg.norm(g); s = size * rng.uniform(.75, 1.25); row = rng.integers(2); base = p[i] - g * s * .35
        side = np.cross(g, rng.normal(0, 1, 3)); side /= np.linalg.norm(side)
        for sd in (side, np.cross(g, side)):
            k = len(P)
            P += [base - sd * s / 2, base + sd * s / 2, base + sd * s / 2 + g * s, base - sd * s / 2 + g * s]
            for q in P[-4:]:
                nn = (q - mid) / ext; nn = nn / (np.linalg.norm(nn) + 1e-6) + [0, .35, 0]; N.append(nn / np.linalg.norm(nn))
            U += [(col * .5 + .004, row * .5 + .496), (col * .5 + .496, row * .5 + .496), (col * .5 + .496, row * .5 + .004), (col * .5 + .004, row * .5 + .004)]
            ao = .42 + .58 * depth ** 1.5; C += [(ao, rng.random(), 0, 1)] * 4; T += [(k, k + 2, k + 1), (k, k + 3, k + 2)]
    return mesh(np.array(P), T, U, np.array(C), nrm=np.array(N))


def bark(v, t, thin):
    v = AX(v.astype(float)); r = np.hypot(v[:, 0], v[:, 2]); t = t.reshape(-1, 3)
    a = np.arctan2(v[:, 2], v[:, 0]); g = mesh(v, t, np.column_stack([a * .5, v[:, 1] * .5]))
    if (g["nrm"][: 40] * (v[:40] * [1, 0, 1])).sum() < 0: g = mesh(v, t[:, ::-1], g["uv"])
    return g


def main():
    out = []; F = {"oak": (0, 1300, 1.25, 330, 2.5, 70, 5.0), "ash": (1, 1200, 1.15, 300, 2.3, 60, 4.6), "hawthorn": (1, 560, .72, 150, 1.4, 34, 2.8)}
    for kind, (col, n0, s0, n1, s1, n2, s2) in F.items():
        for sd in (1, 2):
            nm = f"{kind}{sd}"; tips = Z[nm + "_tips"]; v, t = Z[nm + "_bark1_v"], Z[nm + "_bark1_t"]
            # Level 1 keeps only big wood: triangles that are large enough to see.
            tri = v[t.reshape(-1, 3)]; area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1); big = t.reshape(-1, 3)[area > np.percentile(area, 78)]
            for lod, (n, s) in enumerate(((n0, s0), (n1, s1), (n2, s2))):
                out.append({"name": nm, "material": "leaves", "extra": {"lod": lod}, **cards(tips, n, s, col, sd * 10 + lod)})
                if lod < 2: out.append({"name": nm, "material": "bark", "extra": {"lod": lod}, **bark(v, t if lod == 0 else big.ravel(), lod)})
    # A 2.4 m length of clipped hedge and a rounded gorse bush, both made only of leaf cards.
    rng = np.random.default_rng(5)
    for nm, half in (("hedge", (1.3, .75, .55)), ("gorse", (.9, .55, .8))):
        q = rng.uniform(-1, 1, (900, 3)); q = q[np.abs(q).max(1) > .55] if nm == "hedge" else q[np.linalg.norm(q, axis=1) < 1]
        p = q * half + [0, half[1], 0]; tips = np.column_stack([p[:, 0], -p[:, 2], p[:, 1], q[:, 0], -q[:, 2], q[:, 1] + .3])
        for lod, (n, s) in enumerate(((420, .38), (90, .80), (22, 1.4))): out.append({"name": nm, "material": "leaves" if nm == "hedge" else "gorse", "extra": {"lod": lod}, **cards(tips, n, s, 1, lod + 3)})
    write("trees.bin", out)


main()
