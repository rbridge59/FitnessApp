"""Houses, church, lighthouse, pier and everything else people have built along the coast.

Each model stands on y = 0 with its front facing -z. Wall textures repeat by the metre.
"""
import numpy as np
from pack import write
from geo import *

UPV = np.array([0., 1, 0])
out = []
B = {}


def add(mat, g, rgb=None):
    if rgb is not None: tint(g, *rgb)
    B.setdefault(mat, []).append(g)


def done(name, **extra):
    for k, v in B.items(): out.append({"name": name, "material": k, "extra": extra, **join(v)})
    B.clear()


def wallquad(a, b, y0, y1, mat, rgb, hole=None):
    """Upright wall from a to b (x, z), front on the right-hand side when walking a to b. Holes: (u0, u1, v0, v1)."""
    a, b = np.array([a[0], 0, a[1]], float), np.array([b[0], 0, b[1]], float); L = np.linalg.norm(b - a); d = (b - a) / L; n = np.cross(d, UPV)
    hs = [h for h in (hole or [])]; us = sorted({0, L, *[h[0] for h in hs], *[h[1] for h in hs]}); vs = sorted({y0, y1, *[h[2] for h in hs], *[h[3] for h in hs]})
    for u0, u1 in zip(us[:-1], us[1:]):
        for v0, v1 in zip(vs[:-1], vs[1:]):
            c = ((u0 + u1) / 2, (v0 + v1) / 2)
            if any(h[0] < c[0] < h[1] and h[2] < c[1] < h[3] for h in hs): continue
            add(mat, poly([a + d * u + UPV * v for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], [(u0, -v0), (u1, -v0), (u1, -v1), (u0, -v1)], facing=n), rgb)
    return a, d, n


def obox(o, d, n, u, v, w, su, sv, sw, mat, rgb):
    """Box in wall space: u along, v up, w outwards."""
    g = box((su, sv, sw)); r = np.column_stack([d, UPV, -n if np.linalg.det(np.column_stack([d, UPV, n])) < 0 else n]); add(mat, move(g, o + d * u + UPV * v + n * w, rot=r), rgb)


def window(o, d, n, u0, u1, v0, v1, frame, bars=(2, 2), sill=True, shutters=None, depth=.09):
    cu, w, h = (u0 + u1) / 2, u1 - u0, v1 - v0; q = o - n * depth
    add("glass", poly([q + d * u + UPV * v for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], [(0, 1), (1, 1), (1, 0), (0, 0)], facing=n))
    for u in (u0, u1): add("paint", poly([o + d * u + UPV * v - n * e for v, e in ((v0, 0), (v1, 0), (v1, depth), (v0, depth))], facing=d * (1 if u == u0 else -1)), (.75, .73, .7))
    add("paint", poly([o + d * u + UPV * v1 - n * e for u, e in ((u0, 0), (u1, 0), (u1, depth), (u0, depth))], facing=-UPV), (.55, .54, .52))
    f = .055
    for u in (u0 + f / 2, u1 - f / 2): obox(q, d, n, u, v0, .02, f, h, .045, "paint", frame)
    for v in (v0, v1 - f): obox(q, d, n, cu, v, .02, w, f, .045, "paint", frame)
    for i in range(1, bars[0]): obox(q, d, n, u0 + w * i / bars[0], v0, .015, .028, h, .03, "paint", frame)
    for i in range(1, bars[1]): obox(q, d, n, cu, v0 + h * i / bars[1], .015, w, .032, .035, "paint", frame)
    if sill: obox(o, d, n, cu, v0 - .07, .05, w + .16, .07, .16, "paint", (.82, .81, .78))
    if shutters:
        for u in (u0 - .24, u1 + .24): obox(o, d, n, u, v0, .02, .40, h, .035, "paint", shutters)


def door(o, d, n, u, w, h, rgb, porch=None):
    q = o - n * .10; obox(q, d, n, u, 0.12, .02, w, h - .12, .05, "paint", rgb); obox(o, d, n, u, 0, .18, w + .5, .12, .6, "stone", (.75, .74, .7))
    for k in (-1, 1): obox(q, d, n, u + k * w * .22, .35, .05, w * .30, h * .30, .02, "paint", np.array(rgb) * .82); obox(q, d, n, u + k * w * .22, h * .52, .05, w * .30, h * .38, .02, "paint", np.array(rgb) * .82)
    for k in (-1, 1): obox(o, d, n, u + k * (w / 2 + .05), 0, .01, .10, h + .05, .06, "paint", (.9, .9, .88))
    obox(o, d, n, u, h, .02, w + .3, .14, .10, "paint", (.9, .9, .88)); obox(q, d, n, u + w * .36, h * .48, .08, .04, .04, .05, "brass", (1, 1, 1))
    if porch: obox(o, d, n, u, h + .28, .45, w + .9, .08, 1.0, "slate", (1, 1, 1)); [obox(o, d, n, u + k * (w / 2 + .3), 0, .85, .09, h + .28, .09, "paint", (.92, .92, .9)) for k in (-1, 1)]


def roof(x0, x1, z0, z1, y, pitch, mat, rgb=(1, 1, 1), over=.28, wallmat="render", wallrgb=(1, 1, 1), thick=.13):
    """Pitched roof with the ridge along x."""
    zc, half = (z0 + z1) / 2, (z1 - z0) / 2; rise = half * np.tan(pitch); L = half / np.cos(pitch) + over; xa, xb = x0 - over, x1 + over
    for s in (-1, 1):
        dn = np.array([0, -np.sin(pitch), s * np.cos(pitch)]); top = np.array([0, y + rise + thick, zc]); nn = np.array([0, np.cos(pitch), s * np.sin(pitch)])
        P = [top + [xa, 0, 0], top + [xb, 0, 0], top + [xb, 0, 0] + dn * L, top + [xa, 0, 0] + dn * L]; add(mat, poly(P, [(xa / 2, 0), (xb / 2, 0), (xb / 2, L / 2), (xa / 2, L / 2)], facing=nn), rgb)
        add("paint", poly([p - nn * thick for p in P], facing=-nn), (.5, .48, .45)); e = [P[2], P[3]]; add("paint", poly([e[0], e[1], e[1] - nn * thick, e[0] - nn * thick], facing=dn), (.8, .79, .76))
        for x, f in ((xa, -1), (xb, 1)): add("paint", poly([[x, *(top[1:])], [x, *((top + dn * L)[1:])], [x, *((top + dn * L - nn * thick * 1.6)[1:])], [x, *((top - nn * thick * 1.6)[1:])]], facing=(f, 0, 0)), (.88, .87, .84))
        add("black_plastic", tube([[xa, *((top + dn * (L + .04))[1:] - [.05, 0])], [xb, *((top + dn * (L + .04))[1:] - [.05, 0])]], .055, 6), (1, 1, 1))
    add(mat, tube([[xa, y + rise + thick + .02, zc], [xb, y + rise + thick + .02, zc]], .10, 8), np.array(rgb) * .9)
    for x, f in ((x0, -1), (x1, 1)): add(wallmat, poly([(x, y, z0), (x, y, z1), (x, y + rise, zc)], [(z0, -y), (z1, -y), (zc, -y - rise)], facing=(f, 0, 0)), wallrgb)
    return y + rise + thick


def chimney(x, z, y0, h, w=.62, d=.9, pots=2):
    g = box((w, h, d), (x, y0, z)); add("brick", g, (1, 1, 1)); add("brick", box((w + .12, .14, d + .12), (x, y0 + h - .22, z)), (.8, .8, .8))
    for k in range(pots): add("terracotta", lathe([(0, 0), (.13, 0), (.11, .34), (.13, .40), (.09, .40), (.09, .2)][::-1], 10) | {} if False else move(lathe([(.09, .15), (.09, .40), (.13, .40), (.11, .34), (.13, 0)], 10), (x, y0 + h, z + (k - (pots - 1) / 2) * .36)), (1, 1, 1))


def bush(at, r, seed, rgb=(.9, .9, 1)): add("shrub", blob(r, seed, at), rgb)


def blob(r, seed, at=(0, 0, 0), sq=.85):
    rng = np.random.default_rng(seed); th = np.linspace(0, np.pi, 9); ph = np.linspace(0, 2 * np.pi, 14, endpoint=False); k = rng.normal(0, .09, (9, 14)); k[[0, -1]] = 0
    rr = r * (1 + k); P = np.stack([rr * np.sin(th)[:, None] * np.cos(ph), rr * np.cos(th)[:, None] * np.ones(14) * sq, rr * np.sin(th)[:, None] * np.sin(ph)], 2); return move(grid(P, closed_v=True, flip=False), np.array(at) + [0, r * sq * .8, 0])


WHITE = (.93, .92, .88)


def cottage(name, w, dp, floors, wall, wrgb, rf, seed, pitch=.80, trim=(.95, .95, .93), dcol=(.12, .28, .42), shutters=None, dormers=0, wing=False, shop=None):
    rng = np.random.default_rng(seed); x0, x1, z0, z1 = -w / 2, w / 2, 0, dp; H = 2.45 * floors + .25; n = max(2, round(w / 2.6)); dpos = int(rng.integers(0, n)); cx = (np.arange(n) + .5) * w / n
    holes = []; wins = []; doors = []
    for f in range(floors):
        for i, u in enumerate(cx):
            v0 = .95 + 2.5 * f; ww, wh = (1.15, 1.25) if f == 0 else (1.05, 1.1)
            if f == 0 and shop: continue
            if f == 0 and i == dpos: doors.append(u); holes.append((u - .48, u + .48, 0, 2.08)); continue
            wins.append((u - ww / 2, u + ww / 2, v0, v0 + wh)); holes.append(wins[-1])
    if shop: holes += [(.5, w * .5 - .6, .55, 2.45), (w * .5 + .6, w - .5, .55, 2.45), (w * .5 - .5, w * .5 + .5, 0, 2.2)]; wins += holes[-3:-1]; doors.append(w * .5)
    o, d, nn = wallquad((x1, z0), (x0, z0), 0, H, wall, wrgb, holes)
    for i, h in enumerate(wins): big = h[1] - h[0] > 1.4; window(o, d, nn, *h, trim, (4, 2) if big else (2, 3 if wall == "brick" else 2), shutters=None if big else shutters)
    for u in doors: door(o, d, nn, u, .92, 2.05, dcol, porch=not shop and rng.random() < .55)
    if shop:
        obox(o, d, nn, w / 2, 2.5, .06, w - .4, .42, .12, "paint", shop[1])
        P = [o + d * u + UPV * v + nn * e for u, v, e in ((.3, 2.5, .1), (w - .3, 2.5, .1), (w - .3, 2.02, 1.25), (.3, 2.02, 1.25))]
        for f in (nn + UPV, -nn - UPV): add("awning", poly(P, [(0, 0), (w, 0), (w, 1), (0, 1)], facing=f), shop[0])
    # back and sides
    hb = [(u - .5, u + .5, .95 + 2.5 * f, 2.05 + 2.5 * f) for f in range(floors) for u in cx]; o2, d2, n2 = wallquad((x0, z1), (x1, z1), 0, H, wall, wrgb, hb)
    for h in hb: window(o2, d2, n2, *h, trim)
    for a, b in (((x0, z0), (x0, z1)), ((x1, z1), (x1, z0))):
        hs = [(dp / 2 - .4, dp / 2 + .4, 1.0 + 2.5 * (floors - 1), 2.05 + 2.5 * (floors - 1))]; o3, d3, n3 = wallquad(a, b, 0, H, wall, wrgb, hs); window(o3, d3, n3, *hs[0], trim)
    ridge = roof(x0, x1, z0, z1, H, pitch, rf, wallmat=wall, wallrgb=wrgb)
    chimney(x0 + .5, (z0 + z1) / 2, H + .5, ridge - H + .55); (rng.random() < .6 or n > 3) and chimney(x1 - .5, (z0 + z1) / 2, H + .5, ridge - H + .45)
    for k in range(dormers):
        u = (k + .5) / dormers * w + x0; zf = z0 + .75; y = H + .1; hw = .62
        wallrgb = (.93, .92, .9); wo, wd, wn = wallquad((u + hw, zf), (u - hw, zf), y + .35, y + 1.55, "render", wallrgb, [(.17, 1.07, y + .55, y + 1.4)]); window(wo, wd, wn, .17, 1.07, y + .55, y + 1.4, trim, (2, 2), depth=.05)
        for s in (-1, 1):
            add("render", poly([(u + s * hw, y + .35, zf), (u + s * hw, y + 1.55, zf), (u + s * hw, y + 1.55, zf + 1.3), (u + s * hw, y + .35, zf + .1)], facing=(s, 0, 0)), wallrgb)
            add(rf, poly([(u, y + 2.1, zf - .15), (u, y + 2.1, zf + 2.2), (u + s * (hw + .15), y + 1.5, zf + 2.0), (u + s * (hw + .15), y + 1.5, zf - .15)], [(0, 0), (1.1, 0), (1.1, .45), (0, .45)], facing=(s, 1, 0)), (1, 1, 1))
        add("render", poly([(u - hw, y + 1.55, zf), (u + hw, y + 1.55, zf), (u, y + 2.05, zf)], facing=(0, 0, -1)), wallrgb)
    add("flint", box((w + .06, 2.75, dp + .06), (0, -2.4, dp / 2)), (.85, .85, .85))
    if wing:
        ww = 3.2; wallquad((x1 + ww, z0 + 1.4), (x1, z0 + 1.4), 0, 2.5, wall, wrgb); wallquad((x1 + ww, z1 - .5), (x1 + ww, z0 + 1.4), 0, 2.5, wall, wrgb); wallquad((x1, z1 - .5), (x1 + ww, z1 - .5), 0, 2.5, wall, wrgb)
        roof(x1, x1 + ww, z0 + 1.4, z1 - .5, 2.5, .75, rf, wallmat=wall, wallrgb=wrgb)
    done(name)


def church():
    wallquad((4, 0), (-4, 0), 0, 6, "flint", (1, 1, 1), [(3, 5, 0, 3)]); L = 17
    for s, a, b in ((-1, (-4, 0), (-4, L)), (1, (4, L), (4, 0))):
        hs = [(u - .45, u + .45, 2.0, 4.6) for u in (3, 6.4, 9.8, 13.2)]; o, d, n = wallquad(a, b, 0, 6, "flint", (1, 1, 1), hs)
        for h in hs: window(o, d, n, *h, (.72, .70, .64), (2, 3), sill=True, depth=.25)
        for u in (1.3, 4.7, 8.1, 11.5, 15): obox(o, d, n, u, 0, .4, .6, 4.4, .8, "stone", (.85, .84, .8))
    wallquad((-4, L), (4, L), 0, 6, "flint", (1, 1, 1)); roof(-4, 4, 0, L, 0, .1, "slate") if False else None
    # nave roof runs along z: build along x, then turn
    keep = {k: list(v) for k, v in B.items()}; B.clear(); roof(0, L, -4, 4, 6, .92, "tile", wallmat="flint", over=.35); turned = {k: [move(g, (0, 0, 0), rot=[[0, 0, 1], [0, 1, 0], [1, 0, 0]]) for g in v] for k, v in B.items()}; B.clear(); B.update(keep)
    for k, v in turned.items():
        for g in v:
            t = g["idx"].reshape(-1, 3)[:, ::-1]; B.setdefault(k, []).append(mesh(g["pos"], t, g["uv"], g["col"]))
    T = 15.5; c = 2.7
    for a, b in (((c, -5.2), (-c, -5.2)), ((-c, -5.2), (-c, .2)), ((-c, .2), (c, .2)), ((c, .2), (c, -5.2))):
        hs = [(c - .75, c + .75, 11, 13.6), (c - .3, c + .3, 6.5, 8)] + ([(c - .8, c + .8, 0, 2.7)] if a[0] > b[0] and a[1] < 0 else []); o, d, n = wallquad(a, b, 0, T, "flint", (1, 1, 1), hs)
        for k in range(9): obox(o, d, n, c, 11.1 + k * .28, -.15, 1.5, .06, .3, "wood", (.4, .36, .3))
        add("glass", poly([o - n * .2 + d * u + UPV * v for u, v in ((c - .3, 6.5), (c + .3, 6.5), (c + .3, 8), (c - .3, 8))], facing=n)); obox(o, d, n, c, T - .25, .08, 2 * c + .3, .25, .2, "stone", (.85, .84, .8)); obox(o, d, n, c, 9.6, .05, 2 * c + .2, .2, .12, "stone", (.85, .84, .8))
        for k in range(5): obox(o, d, n, .45 + k * 1.125, T, -.2, .62, .8, .4, "flint", (1, 1, 1))
        if len(hs) == 3: door(o, d, n, c, 1.5, 2.65, (.25, .16, .09))
        for u in (.25, 2 * c - .25): obox(o, d, n, u, 0, .3, .8, 12, .6, "stone", (.85, .84, .8))
    add("slate", poly([(-c, T, -5.2), (c, T, -5.2), (c, T, .2), (-c, T, .2)], facing=UPV))
    ap = np.array([0, T + 5.5, -2.5]); q = [np.array(p) for p in ((-2.2, T, -4.7), (2.2, T, -4.7), (2.2, T, -.3), (-2.2, T, -.3))]
    for i in range(4): a, b = q[i], q[(i + 1) % 4]; add("slate", poly([a, b, ap], [(0, 2.8), (2.2, 2.8), (1.1, 0)], facing=(a + b) / 2 - [0, T, -2.5]))
    add("brass", tube([ap, ap + [0, 1.5, 0]], .04, 6)); add("brass", box((.9, .05, .05), ap + [0, .9, 0])); done("church")
    rng = np.random.default_rng(3)
    for k in range(3): add("stone", box((.65, .9 + .2 * k, .13), (0, 0, 0)), (.62, .62, .57)) if k == 0 else None
    add("stone", move(lathe([(0, .065), (.325, .065), (.325, -.065), (0, -.065)][::-1], 18, "z"), (0, .9, 0)), (.62, .62, .57)); done("gravestone")


def lighthouse():
    # Tapering tower with red and white bands, gallery, lantern room and keeper's cottage
    prof = lambda y: 3.5 - 1.25 * (y / 27) ** .75; bands = 7; H = 27.
    for b in range(bands):
        ys = np.linspace(b * H / bands, (b + 1) * H / bands, 6); g = lathe([(prof(y), y) for y in ys][::-1], 40); g["uv"][:, 0] *= 16; g["uv"][:, 1] = g["pos"][:, 1]; add("render", g, (.70, .06, .05) if b % 2 else (.95, .95, .93))
    add("render", lathe([(3.5, 0), (3.8, .8), (3.9, .8), (3.9, 0)], 40), (.95, .95, .93)); r = prof(H)
    add("stone", lathe([(r, H - .6), (r + .9, H), (r + .95, H + .22), (0, H + .22)][::-1], 40), (.9, .9, .88))
    for k in range(20): a = k / 20 * 2 * np.pi; add("paint", tube([((r + .8) * np.cos(a), H + .2, (r + .8) * np.sin(a)), ((r + .8) * np.cos(a), H + 1.3, (r + .8) * np.sin(a))], .025, 5), (.92, .92, .92))
    for y in (H + .75, H + 1.3): th = np.linspace(0, 2 * np.pi, 41); add("paint", tube(np.column_stack([(r + .8) * np.cos(th), np.full(41, y), (r + .8) * np.sin(th)]), .03, 5, up=(0, 1, 0), caps=False), (.92, .92, .92))
    add("paint", lathe([(1.7, H + .2), (1.7, H + 1.0)][::-1], 24), (.95, .95, .93)); add("lantern_glass", lathe([(1.65, H + 1.0), (1.65, H + 3.2)][::-1], 16)); add("lantern", lathe([(0, H + 1.2), (.5, H + 1.4), (.5, H + 2.7), (0, H + 2.9)][::-1], 14))
    for k in range(12): a = k / 12 * 2 * np.pi; add("paint", tube([(1.67 * np.cos(a), H + 1, 1.67 * np.sin(a)), (1.67 * np.cos(a), H + 3.2, 1.67 * np.sin(a))], .04, 5), (.15, .15, .16))
    add("paint", lathe([(1.95, H + 3.15), (1.9, H + 3.3), (1.2, H + 4.2), (.25, H + 4.7), (.25, H + 5.1), (0, H + 5.2)][::-1], 24), (.12, .13, .14)); add("paint", tube([(0, H + 5.1, 0), (0, H + 6.6, 0)], .04, 6), (.2, .2, .2))
    for y, a in ((5, -1.57), (11, -1.2), (17, -1.9), (22, -1.57), (1, -1.57)):
        o = np.array([np.cos(a) * (prof(y) + .02), y, np.sin(a) * (prof(y) + .02)]); n = np.array([np.cos(a), 0, np.sin(a)]); d = np.cross(UPV, n); obox(o, d, n, 0, 0, 0, .8 if y > 1 else 1.1, 1.2 if y > 1 else 2.2, .12, "paint", (.12, .14, .16) if y > 1 else (.1, .22, .16))
    done("lighthouse")


def seaside():
    for i, c in enumerate(((.20, .50, .72), (.88, .36, .33), (.96, .80, .35), (.35, .66, .52), (.93, .62, .66), (.90, .90, .88))):
        w, dp, h = 2.1, 2.6, 2.1; wt = (.94, .94, .92)
        o, d, n = wallquad((w / 2, 0), (-w / 2, 0), .25, h, "boards", c); wallquad((-w / 2, dp), (w / 2, dp), .25, h, "boards", c); wallquad((-w / 2, 0), (-w / 2, dp), .25, h, "boards", c); wallquad((w / 2, dp), (w / 2, 0), .25, h, "boards", c)
        # ridge front to back
        pk = h + .75
        for z, f in ((0, -1), (dp, 1)): add("boards", poly([(-w / 2, h, z), (w / 2, h, z), (0, pk, z)], [(-w / 2, -h), (w / 2, -h), (0, -pk)], facing=(0, 0, f)), c)
        for s in (-1, 1):
            P = [(0, pk + .06, -.35), (0, pk + .06, dp + .15), (s * (w / 2 + .18), h - .06, dp + .15), (s * (w / 2 + .18), h - .06, -.35)]; add("slate", poly(P, [(0, 0), (1.5, 0), (1.5, .7), (0, .7)], facing=(s, 1, 0)), (1.1, 1.1, 1.1)); add("paint", poly(P, facing=(-s, -1, 0)), wt)
            add("paint", poly([P[0], P[3], np.array(P[3]) - [0, .15, 0], np.array(P[0]) - [0, .15, 0]], facing=(0, 0, -1)), wt)
            obox(o, d, n, w / 2 + s * .36, .3, .03, .70, 1.75, .04, "paint", wt)
            for z in (.2, dp - .2): add("wood", box((.14, .25, .14), (s * .85, 0, z)), (.5, .45, .4))
        add("wood", box((w, .06, .8), (0, .2, -.4)), (.75, .68, .58)); done(f"beach_hut{i}")
    # Pier, 130 m out from its landward end at the origin towards -z, deck at y = 0
    L = 130
    add("wood", box((7, .16, L), (0, -.16, -L / 2)), (.72, .66, .58)); add("wood", box((22, .16, 26), (0, -.16, -L - 13)), (.72, .66, .58))
    for z in np.arange(0, L + 27, 6.5):
        hw = 3 if z < L else 10
        for x in ((-hw, hw) if z < L else (-10, -5, 0, 5, 10)): add("rust", tube([(x, -13, -z), (x, -.2, -z)], .16, 8), (1, 1, 1))
        add("rust", tube([(-hw, -.4, -z), (hw, -.4, -z)], .12, 6)); z < L and [add("rust", tube([(s * hw, -7, -z), (-s * hw, -1, -z)], .05, 5)) for s in (-1, 1)]
    rail = [((s * 3.4, 0), (s * 3.4, -L)) for s in (-1, 1)] + [((s * 3.4, -L), (s * 10.9, -L)) for s in (-1, 1)] + [((s * 10.9, -L), (s * 10.9, -L - 25.9)) for s in (-1, 1)] + [((-10.9, -L - 25.9), (10.9, -L - 25.9))]
    for a, b in rail:
        a3, b3 = np.array([a[0], 0, a[1]]), np.array([b[0], 0, b[1]])
        for y in (.35, .7, 1.1): add("paint", tube([a3 + UPV * y, b3 + UPV * y], .03, 5), (.93, .94, .94))
        for t in np.linspace(0, 1, max(2, int(np.linalg.norm(b3 - a3) / 2.2))): add("paint", tube([a3 + (b3 - a3) * t, a3 + (b3 - a3) * t + UPV * 1.12], .04, 5), (.93, .94, .94))
    for a, b in (((6, -L - 6), (-6, -L - 6)), ((-6, -L - 6), (-6, -L - 20)), ((-6, -L - 20), (6, -L - 20)), ((6, -L - 20), (6, -L - 6))):
        l = np.hypot(b[0] - a[0], b[1] - a[1]); hs = [(u, u + 1.5, .8, 3) for u in np.arange(.7, l - 1.6, 2.2)]; o, d, n = wallquad(a, b, 0, 4, "boards", (.92, .93, .92), hs); [window(o, d, n, *h, (.2, .42, .55), (2, 2)) for h in hs]
    q = [np.array(p) for p in ((-7, 3.9, -L - 5), (7, 3.9, -L - 5), (7, 3.9, -L - 21), (-7, 3.9, -L - 21))]; c = np.array([0, 0, -L - 13.]); q2 = [(p - c) * [.35, 1, .35] + c + [0, 2.6, 0] for p in q]
    for i in range(4): j = (i + 1) % 4; add("slate", poly([q[i], q[j], q2[j], q2[i]], [(0, 2), (7, 2), (5, 0), (2, 0)], facing=(q[i] + q[j]) / 2 - c + [0, 4, 0]), (.75, 1.15, 1.2))
    dome = lathe([(2.6 * np.cos(t), 6.4 + 2.4 * np.sin(t)) for t in np.linspace(0, np.pi / 2, 9)][::-1], 24); add("paint", move(dome, (0, 0, -L - 13)), (.25, .50, .55)); add("paint", tube([(0, 8.7, -L - 13), (0, 12, -L - 13)], .05, 5), (.9, .9, .9)); done("pier")
    # Lamp post, bench, sign, bollard, bin
    g = [tube([(0, 0, 0), (0, .5, 0), (0, .55, 0), (0, 3.6, 0)], [.10, .09, .05, .04], 10), tube([(0, 3.5, 0), (-.0, 3.95, 0), (-.35, 4.2, 0), (-.8, 4.1, 0)], .03, 7), lathe([(.05, 4.0), (.24, 3.85), (.24, 3.8), (0, 3.8)][::-1], 14)]; g[2]["pos"][:, 0] -= .8
    for k in g: add("paint", k, (.07, .13, .15))
    done("lamp")
    for k in range(3): add("wood", box((1.7, .045, .11), (0, .43, -.18 + k * .15)), (.62, .47, .33)); k < 2 and add("wood", box((1.7, .12, .04), (0, .58 + k * .2, .24 + k * .04)), (.62, .47, .33))
    for s in (-1, 1): add("paint", box((.06, .43, .45), (s * .7, 0, 0)), (.07, .08, .08)); add("paint", box((.06, .5, .06), (s * .7, .43, .26)), (.07, .08, .08))
    done("bench")


def boats():
    for i, (hull, L, cab) in enumerate((((.13, .32, .55), 7.5, True), ((.72, .16, .12), 6.5, True), ((.92, .92, .9), 5, False), ((.15, .42, .34), 5.5, False))):
        n = 16; z = np.linspace(-L / 2, L / 2, n); t = (z + L / 2) / L; beam = L * .19 * np.clip(np.sin(np.pi * np.clip(t * .62 + .02, 0, 1)) ** .7, 0, 1); sheer = .75 + .55 * (1 - t) ** 2.2; keel = -.45 + .5 * np.clip(.12 - t, 0, 1) * 8 * .6; s = np.linspace(-1, 1, 13)
        P = np.stack([beam[:, None] * np.sign(s) * np.abs(s) ** .55, keel[:, None] + (sheer - keel)[:, None] * np.abs(s) ** 2.6, np.repeat(z[:, None], 13, 1)], 2); g = grid(P, flip=False); g["col"][:, :3] = np.where((g["pos"][:, 1:2] < .02), (.35, .1, .08), np.where(g["pos"][:, 1:2] > .62 + .5 * (1 - (g["pos"][:, 2:3] + L / 2) / L) ** 2.2, (.93, .93, .9), hull)); add("paint2", g)
        deck = P[:, [0, -1]].copy(); deck[:, :, 1] -= .16; dd = grid(np.stack([deck[:, 0], deck[:, 1]], 1), flip=True); add("wood2", dd, (.62, .55, .45)); tr = P[-1]; add("paint2", poly(tr, facing=(0, 0, 1)), hull)
        if cab:
            add("paint2", box((L * .2, 1.35, L * .2), (0, .6, -L * .06)), (.94, .94, .92)); add("glass", box((L * .203, .42, L * .17), (0, 1.35, -L * .06))); add("paint2", box((L * .23, .07, L * .24), (0, 1.95, -L * .06)), hull); add("paint2", tube([(0, 1.9, 0), (0, 4.0, .1)], .035, 6), (.85, .85, .85)); add("paint2", tube([(0, 3.4, .06), (0, 2.6, L * .4)], .025, 5), (.85, .85, .85))
        else: [add("wood2", box((L * .33, .05, .28), (0, .38, zz)), (.7, .55, .38)) for zz in (-L * .12, L * .16)]
        done(f"boat{i}")
    # Harbour wall section (20 m long, along x) with bollards
    add("stone", box((20, 5.2, 5), (0, -3.4, 0)), (.78, .76, .72)); add("stone", box((20, .28, .8), (0, 1.8, -2.1)), (.9, .88, .84)); [add("paint", move(lathe([(.16, 0), (.13, .4), (.22, .45), (.22, .55), (0, .6)][::-1], 10), (x, 1.8, 1.9)), (.08, .08, .09)) for x in (-7, 0, 7)]; done("quay")


def country():
    # Windmill
    g = lathe([(4.2, 0), (3.9, 2), (3.1, 9), (2.7, 12.5)][::-1], 8); add("boards", flat(g), (.94, .94, .92)); B["boards"][-1]["uv"] = np.column_stack([np.arctan2(B["boards"][-1]["pos"][:, 2], B["boards"][-1]["pos"][:, 0]) * 3.4, -B["boards"][-1]["pos"][:, 1]])
    add("brick", lathe([(4.6, 0), (4.4, 1.3), (4.0, 1.35)][::-1], 8)); add("paint", lathe([(2.95, 12.4), (2.95, 12.8), (2.6, 14.0), (1.4, 15.2), (0, 15.6)][::-1], 20), (.93, .93, .91)); add("wood", tube([(0, 13.4, -2.4), (0, 13.6, -3.8)], .28, 10), (.4, .34, .28))
    for y, a in ((2, -1.57), (6, -1.57), (9.5, -1.57)): add("paint", box((.9, 1.3 if y > 2 else 2.2, .2), (0, y if y > 2 else 0, -(4.2 - y * .125))), (.12, .14, .15))
    done("windmill")
    for k in range(4):
        a = k * np.pi / 2 + .4; d = np.array([np.cos(a), np.sin(a), 0]); s = np.array([-np.sin(a), np.cos(a), 0]); add("wood", tube([d * .2, d * 9.6], [.14, .07], 6), (.92, .92, .9))
        for j in range(14): p = d * (1.8 + j * .57); add("wood", tube([p - s * .15, p + s * 1.55], .025, 4), (.92, .92, .9))
        for w in (.75, 1.55): add("wood", tube([d * 1.8 + s * w, d * 9.3 + s * w], .025, 4), (.92, .92, .9))
    done("windmill_sails")
    # Castle ruin
    rng = np.random.default_rng(8); th = np.linspace(0, 2 * np.pi, 49); top = 11 + 2.5 * np.sin(th * 2 + 1) + rng.normal(0, .7, 49); top[-1] = top[0]; top[20:27] -= 6
    for r0, r1, f in ((5.5, 5.5, 1), (4.2, 4.2, -1)):
        P = np.stack([np.column_stack([r0 * np.cos(th), np.full(49, -1.), r0 * np.sin(th)]), np.column_stack([r1 * np.cos(th), top, r1 * np.sin(th)])]); g = grid(P, uv=np.column_stack([np.tile(th * 5, 2), np.r_[np.full(49, 1.), -top]]), flip=f < 0); add("flint", flat(g), (1, 1, .97))
    P = np.stack([np.column_stack([r * np.cos(th), top, r * np.sin(th)]) for r in (5.5, 4.2)]); add("flint", flat(grid(P, uv=np.column_stack([np.tile(th * 5, 2), np.repeat([0, 1.3], 49)]), flip=False)), (.9, .95, .8))
    for i, (a, L, h) in enumerate(((0.3, 16, 6), (1.9, 12, 4))):
        for k in range(int(L / 1.5)): hh = max(.6, h * (1 - k / (L / 1.5)) + rng.normal(0, .5)); x = 5 + k * 1.5; add("flint", move(box((1.55, hh + 1, 1.3), (x, -1, 0)), (0, 0, 0), yaw=a), (1, 1, .97))
    done("castle_ruin")
    # Sheep: woolly body, dark face and legs
    for nm, hd in (("sheep_grazing", (0, .28, -.78)), ("sheep_standing", (0, .92, -.66))):
        body = move(blob(.42, 5, sq=.9), (0, .28, 0), scale=(.86, 1, 1.35)); add("wool", body, (.84, .81, .73)); add("wool", move(blob(.2, 6), (0, (hd[1] + .55) / 2, -.5), scale=(1, 1.2, 1.2)), (.84, .81, .73)); add("paint", move(blob(.13, 7), (hd[0], hd[1] - .1, hd[2]), scale=(.8, 1, 1.5)), (.10, .09, .08))
        for x in (-.17, .17):
            for z in (-.32, .33): add("paint", tube([(x, .45, z), (x, 0, z)], .035, 6), (.10, .09, .08))
            add("paint", move(blob(.05, 8), (x * .9, hd[1] + .04, hd[2] + .1), scale=(1.6, .6, .8)), (.10, .09, .08))
        done(nm)
    # Gull with bent wings (each wing flaps in the game's shader through the red channel)
    n = 9; z = np.linspace(-.24, .24, n); add("gull", tube(np.column_stack([np.zeros(n), np.zeros(n), z]), [.01, .035, .055, .065, .07, .06, .045, .03, .01], 8), (0, .95, .95))
    for s in (-1, 1): add("gull", mesh([(s * .04, .03, -.10), (s * .34, .10, -.13), (s * .72, .04, .02), (s * .34, .10, .05), (s * .04, .03, .08)], [(0, 1, 3), (0, 3, 4), (1, 2, 3)] if s < 0 else [(0, 3, 1), (0, 4, 3), (1, 3, 2)], col=[(0, .8, .8, 1), (.35, .72, .74, 1), (1, .15, .15, 1), (.35, .7, .72, 1), (0, .8, .8, 1)]))
    done("gull")
    # Low flint garden wall, 3 m
    add("flint", box((3.02, 1.25, .32), (1.5, -.35, 0)), (1, 1, 1)); add("stone", box((3.02, .09, .42), (1.5, .90, 0)), (.9, .88, .82)); done("wall")
    # Post and rail fence (3 m), stile sign, white marker post
    for y in (.45, .85, 1.2): add("wood", box((3.05, .11, .045), (1.5, y - .05, 0)), (.56, .50, .43))
    add("wood", box((.13, 1.38, .13), (0, 0, .06)), (.52, .46, .40)); done("fence")
    add("paint", box((.09, 1.0, .09), (0, 0, 0)), (.93, .93, .92)); add("paint", box((.093, .16, .093), (0, .72, 0)), (.75, .08, .06)); done("marker")
    add("paint", tube([(0, 0, 0), (0, 2.6, 0)], .05, 8), (.93, .93, .92))
    for i, (y, yw) in enumerate(((2.25, .15), (1.95, 3.0))): add("paint", move(box((1.1, .22, .03), (.62, 0, 0)), (0, y, 0), yaw=yw), (.94, .94, .92)); add("paint", move(box((.8, .05, .034), (.62, .085, 0)), (0, y, 0), yaw=yw), (.08, .08, .08))
    done("fingerpost")
    # Start and finish gantry over the road, 9 m between legs
    for s in (-1, 1): add("paint", box((.5, 5.4, .5), (s * 4.7, 0, 0)), (.05, .09, .2)); add("paint", box((1.1, .12, 1.4), (s * 4.7, 0, 0)), (.1, .1, .12))
    add("paint", box((9.9, 1.1, .5), (0, 4.8, 0)), (.05, .09, .2)); add("banner", poly([(4.4, 4.9, -.26), (-4.4, 4.9, -.26), (-4.4, 5.8, -.26), (4.4, 5.8, -.26)], [(1, 1), (0, 1), (0, 0), (1, 0)][::-1] and [(0, 1), (1, 1), (1, 0), (0, 0)], facing=(0, 0, -1))); add("banner", poly([(-4.4, 4.9, .26), (4.4, 4.9, .26), (4.4, 5.8, .26), (-4.4, 5.8, .26)], [(0, 1), (1, 1), (1, 0), (0, 0)], facing=(0, 0, 1))); done("gantry")
    # Bridge parapet, 40 m along z, deck level with the road
    for s in (-1, 1):
        add("stone", box((.45, 1.05, 41), (s * 4.3, -.05, 0)), (.9, .88, .82)); add("stone", box((.62, .14, 41.2), (s * 4.3, 1.0, 0)), (.97, .95, .9))
        for z in (-20.4, 20.4): add("stone", box((.8, 1.5, .8), (s * 4.3, -.05, z)), (.95, .93, .87))
        # three arches on each side
        zz = np.linspace(-20.5, 20.5, 121); u = (zz + 20.5) / 41 * 3 % 1; arch = np.where((u > .1) & (u < .9), -1.1 - 5.5 * (1 - np.sqrt(np.clip(1 - ((u - .5) / .4) ** 2, 0, 1))), -12.); P = np.stack([np.column_stack([np.full(121, s * 4.45), np.zeros(121), zz]), np.column_stack([np.full(121, s * 4.45), arch, zz])]); add("stone", grid(P, uv=np.column_stack([np.tile(zz, 2), np.r_[np.zeros(121), -arch]]), flip=s < 0), (.88, .86, .8))
    P = np.stack([np.column_stack([np.full(121, x), arch, zz]) for x in (-4.45, 4.45)]); add("stone", grid(P, uv=np.column_stack([np.repeat([0, 8.9], 121), np.tile(zz, 2)]), flip=True), (.6, .58, .55)); add("stone", box((8.9, .5, 41), (0, -.62, 0)), (.8, .8, .8)); done("bridge")


if __name__ == "__main__":
    cottage("house0", 7.5, 6.5, 2, "render", WHITE, "tile", 1, dcol=(.10, .30, .45), dormers=0)
    cottage("house1", 8.5, 6.5, 2, "flint", (1, 1, 1), "tile", 2, dcol=(.45, .10, .10))
    cottage("house2", 6.2, 6.0, 2, "render", (.95, .82, .62), "slate", 3, shutters=(.16, .34, .32), dcol=(.16, .34, .32))
    cottage("house3", 10.5, 6.8, 1, "render", WHITE, "tile", 4, pitch=.92, dormers=3, dcol=(.12, .12, .13), wing=True)
    cottage("house4", 7.0, 6.2, 2, "brick", (1, 1, 1), "tile", 5, dcol=(.10, .28, .18))
    cottage("house5", 6.0, 6.0, 2, "render", (.66, .80, .86), "slate", 6, dormers=1, dcol=(.93, .93, .9))
    cottage("house6", 6.4, 6.0, 2, "render", (.93, .72, .68), "slate", 7, dcol=(.2, .22, .3))
    cottage("shop0", 7.0, 7.0, 2, "render", WHITE, "slate", 8, shop=((.16, .42, .62), (.10, .26, .40)), dcol=(.10, .26, .40))
    cottage("shop1", 8.0, 7.0, 3, "brick", (1, 1, 1), "slate", 9, shop=((.72, .16, .14), (.12, .20, .16)), dcol=(.12, .20, .16))
    cottage("pub", 13, 8, 2, "render", WHITE, "tile", 10, pitch=.85, dormers=2, trim=(.08, .08, .09), dcol=(.08, .08, .09), wing=True)
    church(); lighthouse(); seaside(); boats(); country()
    write("buildings.bin", out)
