"""Builds the road bike and the rider. The rider keeps a small skeleton so the game can pedal the legs."""
import json, shutil
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pack import GEN, normals, write
from geo import *
from human import ARA, Pose, axis_rot, mhp, person, two_bone

R = 0.34; REAR = np.array([0, R, 0.50]); FRONT = np.array([0, R, -0.49]); BB = np.array([0, 0.27, 0.09])
CRANK = 0.1725; PEDAL_X = 0.125
SEAT_DIR = np.array([0, 0.959, 0.284]); SADDLE = BB + SEAT_DIR * 0.735
HEAD_T, HEAD_B = np.array([0, 0.835, -0.360]), np.array([0, 0.700, -0.401])
HOOD = np.array([0.205, 0.925, -0.545])


def m(name, material, g, **extra): return {"name": name, "material": material, "extra": extra, **g}


def lerp(a, b, n): return np.linspace(a, b, n)


def curve(pts, n=24):
    from scipy.interpolate import CubicSpline
    p = np.asarray(pts, float); t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    return CubicSpline(t, p)(np.linspace(0, t[-1], n))


def wheel(rear):
    depth = 0.055 if rear else 0.045
    tyre = lathe([(R - .024 + .0145 * np.cos(a), .0145 * np.sin(a)) for a in np.linspace(-2.2, 2.2, 12)][::-1], 72, "x")
    tyre["pos"][:, [1, 2]] *= R / np.abs(np.linalg.norm(tyre["pos"][:, 1:], axis=1)).max()
    r1, r0 = R - .021, R - .021 - depth
    rim = lathe([(r1, .0125), (r1 - .012, .0135), (r0 + .012, .010), (r0, .003), (r0, -.003), (r0 + .012, -.010), (r1 - .012, -.0135), (r1, -.0125)][::-1], 72, "x")
    hub = lathe([(0, .05), (.013, .05), (.013, .035), (.022, .033), (.022, .028), (.012, .024), (.012, -.024), (.022, -.028), (.022, -.033), (.013, -.035), (.013, -.05), (0, -.05)][::-1], 20, "x")
    spokes = []
    for i in range(20):
        a = i / 20 * 2 * np.pi; s = 1 if i % 2 else -1; b = a + (0.32 if (i // 2) % 2 else -0.32)
        spokes.append(tube([(s * .03, .02 * np.cos(b), .02 * np.sin(b)), (s * .002, (r0 + .004) * np.cos(a), (r0 + .004) * np.sin(a))], .0011, 5, caps=False))
    disc = lathe([(.05, -.0385), (.08, -.0385), (.08, -.0400), (.05, -.0400)], 40, "x")
    out = [("rubber", tyre), ("carbon", rim), ("black_metal", hub), ("steel", join(spokes)), ("steel", disc)]
    if rear:
        cogs = [lathe([(.012, .018 + i * .0032), (.052 - i * .0034, .018 + i * .0032), (.052 - i * .0034, .0195 + i * .0032), (.012, .0195 + i * .0032)][::-1], 32, "x") for i in range(10)]
        out.append(("steel", join(cogs)))
    return out


def bike():
    out = []
    frame = []
    drop = lambda n, a, b: np.column_stack([np.linspace(a[0], b[0], n), np.linspace(a[1], b[1], n)])
    seat_top = BB + SEAT_DIR * 0.50
    # squash columns: across the bike, then along its length
    frame.append(tube(lerp(HEAD_B + [0, .035, .012], BB + [0, .012, -.01], 10), np.linspace(.030, .034, 10), 16, drop(10, (.72, 1.15), (.95, 1.0))))
    frame.append(tube(lerp(HEAD_T + [0, -.028, .008], seat_top + [0, -.02, 0], 10), np.linspace(.024, .017, 10), 16, (.8, 1.0)))
    frame.append(tube(lerp(BB, seat_top + SEAT_DIR * .015, 10), np.linspace(.029, .021, 10), 16, drop(10, (.95, 1.0), (.62, 1.15))))
    frame.append(tube(lerp(HEAD_B, HEAD_T, 8), np.interp(np.linspace(0, 1, 8), [0, .5, 1], [.030, .025, .026]), 16, (.85, 1.1)))
    for s in (-1, 1):
        frame.append(tube(curve([BB + [s * .022, 0, .025], BB + [s * .045, .02, .18], REAR + [s * .062, 0, -.01]]), np.linspace(.016, .009, 24), 10, (.7, 1.1)))
        frame.append(tube(curve([seat_top + [s * .012, -.09, .012], seat_top + [s * .045, -.20, .10], REAR + [s * .062, .01, -.005]]), np.linspace(.011, .007, 24), 10, (.8, 1.2)))
        frame.append(tube(curve([HEAD_B + [s * .012, -.004, 0], HEAD_B + [s * .040, -.05, -.008], HEAD_B + [s * .049, -.16, -.028], FRONT + [s * .056, 0, 0]]), np.linspace(.019, .009, 24), 12, drop(24, (.8, 1.15), (.6, 1.1))))
    frame.append(tube(lerp(BB + [-.043, 0, 0], BB + [.043, 0, 0], 2), .026, 18))
    out.append(m("frame", "frame", join(frame)))
    # seat post, saddle, bars, stem, hoods
    out.append(m("post", "carbon", tube(lerp(seat_top, SADDLE - [0, .045, 0], 4), .0135, 12, (.7, 1.25))))
    z = np.linspace(-.145, .125, 22); w = np.interp(z, [-.145, -.10, -.02, .06, .11, .125], [.016, .020, .028, .064, .070, .045])
    ring = np.linspace(0, 2 * np.pi, 20, endpoint=False)
    sad = np.array([np.column_stack([ww * np.cos(ring), np.where(np.sin(ring) > 0, .014, .022 * min(1, .5 + ww * 8)) * np.sin(ring) - .010 * np.exp(-(ww * np.cos(ring) / .012) ** 2) * (np.sin(ring) > 0) + .012 * ((zz - .02) / .13) ** 2, np.full(20, zz)]) for zz, ww in zip(z, w)])
    sad = np.concatenate([sad.mean(1, keepdims=True).repeat(20, 1)[:1], sad, sad.mean(1, keepdims=True).repeat(20, 1)[-1:]])
    out.append(m("saddle", "saddle", move(grid(sad, closed_v=True, flip=True), SADDLE - [0, .014, 0])))
    rails = [tube(curve([SADDLE + [s * .012, -.03, -.10], SADDLE + [s * .021, -.047, -.03], SADDLE + [s * .021, -.047, .05], SADDLE + [s * .028, -.026, .10]], 14), .0035, 6) for s in (-1, 1)]
    out.append(m("rails", "black_metal", join(rails)))
    bar_c = np.array([0, .895, -.458])
    bars = [tube(lerp(HEAD_T, HEAD_T + [0, .036, .011], 2), .021, 16), tube(lerp(HEAD_T + [0, .02, .004], bar_c, 6), np.linspace(.019, .017, 6), 14, (.9, 1.0))]
    bars.append(tube(lerp([-.10, .895, -.458], [.10, .895, -.458], 6), .0159, 14))
    tape = []
    for s in (-1, 1):
        top = curve([(s * .10, .895, -.458), (s * .165, .896, -.462), (s * .200, .897, -.482), (s * .205, .893, -.525), (s * .206, .862, -.550), (s * .209, .815, -.535), (s * .212, .782, -.490), (s * .214, .772, -.425)], 40)
        tape.append(tube(top, .0162, 12))
        hood = curve([(s * .204, .888, -.500), (s * .205, .904, -.535), (s * .205, .925, -.575), (s * .204, .955, -.598)], 14)
        tape.append(tube(hood, np.interp(np.linspace(0, 1, 14), [0, .4, .8, 1], [.016, .018, .017, .011]), 12, (.85, 1.15)))
        bars.append(tube(curve([(s * .205, .925, -.590), (s * .209, .88, -.612), (s * .213, .82, -.600), (s * .216, .775, -.580)], 14), np.linspace(.008, .006, 14), 8, (1.4, .6)))
    out.append(m("bars", "carbon", join(bars))); out.append(m("tape", "tape", join(tape)))
    # head unit on an out-front mount
    unit = move(flat(box((.050, .012, .082))), (0, .905, -.520), rot=[[1, 0, 0], [0, .985, -.17], [0, .17, .985]])
    out.append(m("computer", "black_plastic", join([unit, tube([(0, .897, -.468), (0, .902, -.505)], .008, 8)])))
    out.append(m("screen", "screen", move(poly([(-.021, .0125, .032), (.021, .0125, .032), (.021, .0125, -.034), (-.021, .0125, -.034)], facing=(0, 1, 0)), (0, .905, -.520), rot=[[1, 0, 0], [0, .985, -.17], [0, .17, .985]])))
    # bottle and cage on the down tube
    dt = (HEAD_B - BB); dt /= np.linalg.norm(dt); nn = np.array([0, -dt[2], dt[1]]) * (1 if -dt[2] > 0 else -1); c0 = BB + dt * .16 + nn * .066
    prof = [(0, 0), (.034, 0), (.036, .0), (.0365, .11), (.031, .125), (.0365, .14), (.036, .165), (.026, .180), (.018, .182), (.016, .20), (0, .20)]
    rot = np.column_stack([(1, 0, 0), dt, np.cross((1, 0, 0), dt)])
    bottle = lathe(prof, 24)
    out.append(m("bottle", "bottle", move(bottle, c0, rot=rot)))
    out.append(m("cage", "carbon", join([move(tube(curve([(s * .02, .0, -.036), (s * .039, .03, .0), (s * .036, .09, .012), (0, .10, .038)], 14), .003, 6), c0, rot=rot) for s in (-1, 1)])))
    # drivetrain: chain runs and rear mech
    ch = []
    top_r, top_f = REAR + [.040, .038, 0], BB + [.046, .088, 0]
    ch.append(tube([top_r, top_f], .0032, 6, (.9, 1.5)))
    ch.append(tube(curve([REAR + [.040, -.036, -.015], REAR + [.040, -.085, -.02], REAR + [.040, -.150, -.035], REAR + [.042, -.165, -.055], REAR + [.043, -.155, -.08], BB + [.046, -.092, 0]], 30), .0032, 6, (.9, 1.5)))
    out.append(m("chain", "steel", join(ch)))
    mech = [tube([REAR + [.052, -.015, 0], REAR + [.056, -.07, -.012]], .011, 8), tube([REAR + [.047, -.075, -.012], REAR + [.047, -.155, -.05]], .006, 8, (1, 2.2)), lathe([(.018, .036), (.018, .044), (0, .044)], 14, "x")]
    mech[2] = move(mech[2], REAR + [0, -.075, -.012])
    out.append(m("mech", "black_metal", join(mech)))
    lamp = move(lathe([(0, .024), (.016, .024), (.018, .016), (.018, 0), (0, 0)], 16, "z"), BB + SEAT_DIR * .62 + [0, 0, .042], rot=np.diag([-1, 1, -1]))
    out.append(m("lamp", "rear_light", lamp))
    for i, (nm, hub) in enumerate((("wheel_r", REAR), ("wheel_f", FRONT))):
        for mat, g in wheel(i == 0): out.append(m(nm, mat, g, pivot=hub.tolist()))
    # crankset: spider ring, chainring and both arms, spun as one
    ringm = lathe([(.080, .0425), (.0995, .0425), (.0995, .0455), (.080, .0455)][::-1], 60, "x")
    teeth = [box((.002, .006, .004)) for _ in range(50)]
    teeth = [move(t, (.044, .0985 * np.cos(a), .0985 * np.sin(a)), rot=[[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]]) for t, a in zip(teeth, np.linspace(0, 2 * np.pi, 50, endpoint=False))]
    arms = []
    for k in range(4):
        a = np.pi / 4 + k * np.pi / 2; arms.append(tube([(.048, 0, 0), (.045, .088 * np.cos(a), .088 * np.sin(a))], [.012, .006], 8, (.6, 1)))
    arms += [tube(lerp((.058, 0, 0), (.070, 0, -CRANK), 5), [.016, .013, .011, .011, .012], 12, (.55, 1.1)), tube(lerp((-.058, 0, 0), (-.070, 0, CRANK), 5), [.016, .013, .011, .011, .012], 12, (.55, 1.1)), tube([(-.062, 0, 0), (.062, 0, 0)], .012, 14)]
    out.append(m("crank", "steel", join([ringm] + teeth), pivot=BB.tolist())); out.append(m("crank", "carbon", join(arms), pivot=BB.tolist()))
    for s, nm in ((1, "pedal_r"), (-1, "pedal_l")):
        g = join([tube([(-s * .05, 0, 0), (s * .02, 0, 0)], .006, 8), flat(box((.055, .016, .075), (0, -.008, -.005)))])
        out.append(m(nm, "black_metal", g))
    return out


def helmet_and_glasses(c, top):
    """Made around the upright head. c: middle of the skull; top: crown height."""
    q = lambda x, y, z: ((x - c[0]) / .096, (y - c[1]) / .128, (z - c[2]) / .138)

    def f(x, y, z):
        a, b, d = q(x, y, z); r = np.sqrt(a * a + b * b + d * d); shell = (r - 1) * .108
        inner = (np.sqrt((a * 1.13) ** 2 + (b * 1.12) ** 2 + (d * 1.09) ** 2) - 1) * .108
        out = np.maximum(shell, -inner)
        low = c[1] + .028 + .040 * np.clip((z - c[2]) / -.14, -1, 1) + .012 * np.abs(a)  # brim: higher at the brow, lower at the nape
        out = np.maximum(out, low - y)
        zz, xx = z - c[2], np.abs(x - c[0])
        slots = np.minimum.reduce([np.maximum.reduce([np.abs(xx - x0 * (1 - .25 * np.abs(zz) / .14)) - w, np.abs(zz - z0) - L]) for x0, w, z0, L in ((0, .008, -.02, .085), (.030, .0085, -.03, .08), (.030, .0085, .095, .035), (.058, .008, -.02, .07), (.058, .008, .085, .025))])
        return np.maximum(out, -np.maximum(slots, -(y - (c[1] + .055))))
    lo, hi = np.array(c) - [.115, .05, .16], np.array(c) + [.115, .15, .16]
    hel = surface(f, lo, hi, .0034)
    # wraparound lens
    th = np.linspace(-1.25, 1.25, 36); rows = []
    for v in np.linspace(0, 1, 9):
        drop = .055 * v; notch = .016 * np.exp(-(th / .13) ** 2) * v
        rows.append(np.column_stack([.079 * np.sin(th), np.full(36, c[1] + .032) - drop * (1 - .45 * (np.abs(th) / 1.25) ** 3) + notch, c[2] - .012 - .108 * np.cos(th) + .010 * v]))
    lens = grid(np.array(rows), flip=False)
    back = grid(np.array(rows) + [0, 0, .001], flip=True)
    arm = [tube([(s * .076, c[1] + .022, c[2] - .045), (s * .083, c[1] + .020, c[2] + .045)], .003, 6, (.7, 1.8)) for s in (-1, 1)]
    straps = [tube(curve([(s * .082, c[1] + .03, c[2] - .03), (s * .079, c[1] - .05, c[2] - .005), (s * .045, c[1] - .125, c[2] - .045), (0, c[1] - .142, c[2] - .055)], 14), .0035, 6, (.4, 1.6)) for s in (-1, 1)]
    return hel, join([lens, back]), join(arm + straps)


def cap_and_glasses(c, top):
    """A running cap: a dome that hugs the skull, and a curved peak."""
    u = np.linspace(0, 1, 14); th = np.linspace(0, 2 * np.pi, 40, endpoint=False); rows = []
    for k in u:
        a = k * 1.62; r, y = np.sin(a), np.cos(a)
        rows.append(np.column_stack([c[0] + .090 * r * np.sin(th), c[1] + .020 + .098 * y - .012 * k * np.cos(th), c[2] + (.118 * np.where(np.cos(th) > 0, 1.03, .97)) * r * np.cos(th)]))
    dome = grid(np.array(rows), closed_v=True)
    if (dome["nrm"] * (dome["pos"] - c)).sum() < 0: dome = grid(np.array(rows), closed_v=True, flip=True)
    t = np.linspace(-1.05, 1.05, 24); peak = []
    for k in np.linspace(0, 1, 6): peak.append(np.column_stack([c[0] + .088 * np.sin(t), np.full(24, c[1] + .030) - .010 * k - .030 * np.sin(t) ** 2 * (.4 + .6 * k), c[2] - .112 * np.cos(t) - .070 * k * np.cos(t) ** .6]))
    peak = np.array(peak); g = join([grid(peak), grid(peak - [0, .004, 0], flip=True)])
    return [("cap", "cap", join([dome, g])), ("glasses", "lens", helmet_and_glasses(c, top)[1])]


def rider(stand=False):
    """The cyclist, or with `stand` a standing athlete whose whole skeleton the game can move (runner and rower)."""
    meta, a, v = person({"macrodetails/caucasian-male-young": 1, "macrodetails/universal-male-young-averagemuscle-averageweight": .55, "macrodetails/universal-male-young-averagemuscle-minweight": .45})
    P = Pose(meta, a, v); X = (1, 0, 0)
    quads = a["faceVerts"].reshape(-1, 4).astype(int); quv = a["faceUVs"].reshape(-1, 4).astype(int); uvs = a["uvs"].reshape(-1, 2)
    nb = len(P.names); o = a["wOff"].astype(int); vi = np.repeat(np.arange(len(o) - 1), np.diff(o))
    W = np.zeros((len(v), nb), np.float32); np.add.at(W, (vi, a["wBone"]), a["wVal"]); W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    group = lambda keys: W[:, [any(n.startswith(k) for k in keys) for n in P.names]].sum(1)
    along = lambda b0, b1, end: ((v - P.head[b0]) @ (d := (getattr(P, end)[b1] - P.head[b0]))) / (d @ d)

    # Which cloth covers each vertex, decided in the upright pose.
    arm = group(["upperarm", "lowerarm"]); hand = group(["wrist", "finger", "metacarpal"]); leg = group(["upperleg", "lowerleg"]); foot = group(["foot", "toe"])
    left = v[:, 0] < 0
    t_arm = np.where(left, along("upperarm01.L", "lowerarm01.L", "head"), along("upperarm01.R", "lowerarm01.R", "head"))
    t_fore = np.where(left, along("lowerarm01.L", "wrist.L", "head"), along("lowerarm01.R", "wrist.R", "head"))
    t_thigh = np.where(left, along("upperleg01.L", "lowerleg01.L", "head"), along("upperleg01.R", "lowerleg01.R", "head"))
    t_shin = np.where(left, along("lowerleg01.L", "foot.L", "head"), along("lowerleg01.R", "foot.R", "head"))
    fingers = group(["finger"])
    armside = (np.abs(v[:, 0]) > .19) & (v[:, 1] > .1)
    neckline = v[:, 1] > .69 - .035 * np.clip(-v[:, 2] / .05, -1, 1) + .6 * np.clip(np.abs(v[:, 0]) - .065, 0, 1)
    waist = .165
    legside = v[:, 1] < .14
    jersey = ~armside & (v[:, 1] > waist) & ~neckline | armside & (t_arm < .72) & (v[:, 1] > .3)
    bib = ~armside & (v[:, 1] <= waist + .03) & (~legside | (t_thigh < .78))
    sock = legside & (t_shin > .70)
    glove = armside & (t_fore > .97) & (fingers < .75)
    skin = np.ones(len(v), bool); skin[13380:] = False

    # Smooth the cloth so it reads as fabric, not paint.
    E = np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]], quads[:, [2, 3]], quads[:, [3, 0]]]); E = np.unique(np.sort(E[E[:, 0] != E[:, 1]], 1), axis=0)
    deg = np.bincount(E.ravel(), minlength=len(v)).astype(float)
    tri = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    def relax(p, mask, n, k=.5):
        p = p.copy()
        for _ in range(n):
            s = np.zeros_like(p); np.add.at(s, E[:, 0], p[E[:, 1]]); np.add.at(s, E[:, 1], p[E[:, 0]])
            p[mask] += k * (s[mask] / deg[mask, None] - p[mask])
        return p
    nr = -normals(v, tri[:, ::-1].ravel())
    if (nr[:13380] * (v[:13380] - [0, .2, 0])).sum() < 0: nr = -nr
    vj = relax(v, jersey & (deg > 0), 10) + nr * .008; vb = relax(v, bib & (deg > 0), 4) + nr * .0045
    vs = v + nr * .003

    if not stand:
        # Riding position.
        P.turn("root", X, -30)
        for n, dg in (("spine05", 5), ("spine04", 6), ("spine03", 7), ("spine02", 6), ("spine01", 3)): P.turn(n, X, -dg)
        for n, dg in (("neck01", 14), ("neck02", 12), ("neck03", 8), ("head", 12)): P.turn(n, X, dg)
        hip = (P.at("upperleg01.L") + P.at("upperleg01.R")) / 2
        want_hip = SADDLE + [0, .082, -.012]; shift = want_hip - hip
        rest = {}
        for s, side in ((-1, "L"), (1, "R")):
            sh = P.at("upperarm01." + side); w = HOOD * [s, 1, 1] + [-s * .004, .034, .078] - shift
            l1 = np.linalg.norm(P.head["lowerarm01." + side] - P.head["upperarm01." + side]); l2 = np.linalg.norm(P.head["wrist." + side] - P.head["lowerarm01." + side])
            P.aim("upperarm01." + side, "lowerarm01." + side, "head", two_bone(sh, w, l1, l2, np.array([s * .75, -1., .25])))
            P.aim("lowerarm01." + side, "wrist." + side, "head", w)
            # hand lies along the hood, palm inwards-down, fingers wrapped
            k1, k0 = P.at(f"finger3-1.{side}"), P.at("wrist." + side)
            P.aim("wrist." + side, f"finger3-1.{side}", "head", k0 + np.array([-s * .10, -.24, -1.]))
            f = P.at(f"finger3-1.{side}") - P.at("wrist." + side); f /= np.linalg.norm(f)
            across = P.at(f"finger2-1.{side}") - P.at(f"finger5-1.{side}"); across -= f * (across @ f); goal = np.array([-s * .75, .66, 0.]); goal -= f * (goal @ f)
            ang = np.degrees(np.arctan2(np.cross(across, goal) @ f, across @ goal)); P.turn("wrist." + side, f, ang)
            pin = P.at(f"finger2-1.{side}") - P.at(f"finger5-1.{side}"); pin /= np.linalg.norm(pin)
            for j, dg in ((1, 38), (2, 48), (3, 30)):
                for q in range(2, 6): P.turn(f"finger{q}-{j}.{side}", pin, dg * s)
            lh = P.at("upperleg01." + side); L1 = np.linalg.norm(P.head["lowerleg01." + side] - P.head["upperleg01." + side]); L2 = np.linalg.norm(P.head["foot." + side] - P.head["lowerleg01." + side])
            toe0 = P.head["toe2-1." + side] - P.head["foot." + side]; yaw = np.arctan2(toe0[0], -toe0[2]) - s * .06  # nearly straight ahead
            ank = np.array([s * PEDAL_X, BB[1] + .100, BB[2] - CRANK + np.hypot(toe0[0], toe0[2]) - .012]) - shift
            knee = two_bone(lh, ank, L1, L2, np.array([s * .05, 0, -1.]))
            P.aim("upperleg01." + side, "lowerleg01." + side, "head", knee); P.aim("lowerleg01." + side, "foot." + side, "head", ank)
            P.rot["foot." + side] = P.world(P.parent["foot." + side])[:3, :3].T @ axis_rot((0, 1, 0), yaw)  # sole level
            rest[side] = {"hip": (lh + shift).tolist(), "knee": (P.at("lowerleg01." + side) + shift).tolist(), "ankle": (P.at("foot." + side) + shift).tolist(), "thigh": L1, "shin": L2}
    else:
        shift = np.zeros(3)
        for s, side in ((-1, "L"), (1, "R")):
            pin = P.at(f"finger2-1.{side}") - P.at(f"finger5-1.{side}"); pin /= np.linalg.norm(pin)
            for j, dg in ((1, 42), (2, 55), (3, 35)):
                for q in range(2, 6): P.turn(f"finger{q}-{j}.{side}", pin, dg * s)
            toe0 = P.head["toe2-1." + side] - P.head["foot." + side]
            P.rot["foot." + side] = axis_rot((0, 1, 0), np.arctan2(toe0[0], -toe0[2]) - s * .06)
    pose = lambda p: P.skin(p) + shift

    # Small skeleton: 0 body, then thigh, shin, foot for left and right.
    bones = ["body", "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R"]
    G = np.zeros((len(v), 7), np.float32)
    for i, n in enumerate(P.names):
        side = 0 if n.endswith(".L") else 3
        g = 1 + side if n.startswith("upperleg") else 2 + side if n.startswith("lowerleg") else 3 + side if n.startswith(("foot", "toe")) else 0
        G[:, g] += W[:, i]
    if stand:
        start = {"root": "pelvis", "spine05": "pelvis", "spine04": "spine", "spine03": "spine", "spine02": "chest", "neck01": "neck", "head": "head"}
        for q in "LR": start |= {f"upperarm01.{q}": f"upperarm.{q}", f"lowerarm01.{q}": f"forearm.{q}", f"wrist.{q}": f"hand.{q}", f"upperleg01.{q}": f"thigh.{q}", f"lowerleg01.{q}": f"shin.{q}", f"foot.{q}": f"foot.{q}"}
        bones = ["pelvis", "spine", "chest", "neck", "head"] + [f"{b}.{q}" for q in "LR" for b in ("upperarm", "forearm", "hand", "thigh", "shin", "foot")]
        G = np.zeros((len(v), len(bones)), np.float32)
        for i, n in enumerate(P.names):
            while n not in start: n = P.parent[n]
            G[:, bones.index(start[n])] += W[:, i]
    def pick(G):
        b = np.argsort(-G, 1)[:, :4]; w = np.take_along_axis(G, b, 1); return b, w / w.sum(1, keepdims=True)

    out = []
    def part(name, mat, verts, mask, uvkind="tex", need=4):
        f = mask[quads].sum(1) >= need; q, u = quads[f], quv[f]
        key = q.ravel() * 100000 + (u.ravel() if uvkind == "tex" else 0); uniq, inv = np.unique(key, return_inverse=True)
        vid = uniq // 100000; t = inv.reshape(-1, 4); tr = np.concatenate([t[:, [0, 1, 2]], t[:, [0, 2, 3]]])
        p = pose(verts)[vid]
        full = normals_smooth(pose(verts), quads)
        uv = uvs[uniq % 100000] * [1, -1] + [0, 1] if uvkind == "tex" else flat_uv(v[vid], nr[vid])
        n = full[vid]; c = np.cross(p[tr[:, 1]] - p[tr[:, 0]], p[tr[:, 2]] - p[tr[:, 0]])
        if (c * n[tr[:, 0]]).sum() > 0: tr = tr[:, ::-1]
        b, w = pick(G[vid]); col = np.ones((len(vid), 4))
        if name == "skin":
            scalp = (v[vid, 1] > .845) | ((v[vid, 1] > .765) & (v[vid, 2] > .0) & (group(["head"])[vid] > .4)); col[scalp, :3] = (.16, .11, .08)
        out.append({"name": name, "material": mat, "extra": {"skinned": True}, "pos": p, "nrm": n, "uv": uv, "col": col, "bones": b, "weights": w, "idx": tr.ravel()})
    def normals_smooth(p, q):
        tr = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); n = normals(p, tr.ravel())
        return n if (n[:13380] * nr_pose[:13380]).sum() > 0 else -n
    e = .001; base = pose(v); nr_pose = pose(v + nr * e) - base
    def flat_uv(p, n):
        back = n[:, 2] > 0; u = np.where(back, .75 + p[:, 0] / 1.3, .25 - p[:, 0] / 1.3)
        return np.column_stack([u, 1 - (p[:, 1] - .1) / .6])

    drop = np.zeros(len(v), bool); sm, sa = mhp("proxies/shoes_shoes05.pack"); drop[sa["deleteVerts"].astype(int)] = True
    # Skin under the kit is left out so it can't poke through. Standing up straight, the back of the shirt lies closer to it.
    back = stand & (v[:, 2] > 0); tuck_y = np.where(back, .665, .62); tuck_x = np.where(back, .08, .10)
    if stand: drop &= foot > .9  # the trainers are lower than the shoes this list was made for
    show = skin & ~drop & ~(jersey & ((armside & (t_arm < .6)) | (~armside & ((v[:, 1] < tuck_y) | (np.abs(v[:, 0]) > tuck_x))))) & ~(bib & (t_thigh < .70)) & ~(sock & (t_shin > (.90 if stand else .76)))
    part("skin", "skin", v, show, need=3)
    part("jersey", "jersey", vj, jersey, "flat"); part("bib", "bib", vb, bib, "flat")
    part("sock", "sock", vs, sock & ~(foot > .9), "flat", 3); stand or part("glove", "glove", vs, glove, "flat", 3)

    # Shoes follow the body mesh through three reference points per vertex.
    ref = sa["refs"].reshape(-1, 3).astype(int); rw = sa["weights"].reshape(-1, 3)
    sc = np.array([abs(v[i, k] - v[j, k]) / d for k, (i, j, d) in enumerate(sm["scale"])])
    sv = np.einsum("nij,ni->nj", v[ref], rw) + sa["offsets"].reshape(-1, 3) * sc * [-1, 1, -1]
    near = ref[np.arange(len(ref)), np.abs(rw).argmax(1)]
    Pw = np.array([P.world(n) for n in P.names]); footbone = np.where(sv[:, 0] < 0, P.names.index("foot.L"), P.names.index("foot.R"))
    sp = np.einsum("nij,nj->ni", Pw[footbone], np.column_stack([sv, np.ones(len(sv))]))[:, :3] + shift
    fq = sa["faceVerts"].reshape(-1, 4).astype(int); fu = sa["faceUVs"].reshape(-1, 4).astype(int); su = sa["uvs"].reshape(-1, 2)
    uniq, inv = np.unique(fq.ravel() * 100000 + fu.ravel(), return_inverse=True); vid = uniq // 100000; t = inv.reshape(-1, 4); tr = np.concatenate([t[:, [0, 1, 2]], t[:, [0, 2, 3]]])
    g = mesh(sp[vid], tr, su[uniq % 100000] * [1, -1] + [0, 1])
    ctr = np.where(sp[vid][:, :1] < 0, sp[sp[:, 0] < 0].mean(0), sp[sp[:, 0] > 0].mean(0))
    if (g["nrm"] * (g["pos"] - ctr)).sum() < 0: g = mesh(sp[vid], tr[:, ::-1], g["uv"])
    b = np.zeros((len(vid), 4), int); b[:, 0] = np.where(sp[vid][:, 0] < 0, bones.index("foot.L"), bones.index("foot.R")); w = np.zeros((len(vid), 4)); w[:, 0] = 1
    if stand:
        # Trainers: cut the shoe down to below the ankle, sloping up towards the heel, and give it a white sole.
        ground = g["pos"][:, 1].min(); y = g["pos"][:, 1] - ground; toe, heel = g["pos"][:, 2].min(), g["pos"][:, 2].max()
        cut = .078 + .022 * (g["pos"][:, 2] - toe) / (heel - toe)
        tr = g["idx"].reshape(-1, 3); keep = (y - cut)[tr].mean(1) < 0; sole = y[tr].mean(1) < .024
        g["pos"][:, 1] = np.minimum(y, cut) + ground
        for nm, sel in (("shoe", keep & ~sole), ("sole", keep & sole)): out.append({"name": nm, "material": nm, "extra": {"skinned": True}, **g, "idx": tr[sel].ravel(), "bones": b, "weights": w})
    else: out.append({"name": "shoe", "material": "shoe", "extra": {"skinned": True}, **g, "bones": b, "weights": w})

    headv = v[:13380][(group(["head"])[:13380] > .5)]
    top = headv[:, 1].max(); c = np.array([0, top - .105, (headv[headv[:, 1] > top - .12][:, 2].min() + headv[headv[:, 1] > top - .12][:, 2].max()) / 2])
    H = P.world("head")
    if stand:
        at = lambda n: (P.at(n) + shift).tolist()
        joints = {"pelvis": ((P.at("upperleg01.L") + P.at("upperleg01.R")) / 2 + shift).tolist(), "spine": at("spine04"), "chest": at("spine02"), "neck": at("neck01"), "head": at("head")}
        for q in "LR":
            joints |= {f"upperarm.{q}": at(f"upperarm01.{q}"), f"forearm.{q}": at(f"lowerarm01.{q}"), f"hand.{q}": at(f"wrist.{q}"), f"thigh.{q}": at(f"upperleg01.{q}"), f"shin.{q}": at(f"lowerleg01.{q}"),
                       f"foot.{q}": at(f"foot.{q}"), f"knuckle.{q}": at(f"finger3-1.{q}"), f"index.{q}": at(f"finger2-1.{q}"), f"little.{q}": at(f"finger5-1.{q}"), f"ball.{q}": at(f"toe2-1.{q}")}
        ground = min(p["pos"][:, 1].min() for p in out)
        for p in out: p["pos"] = p["pos"] - [0, ground, 0]
        joints = {k: [j[0], j[1] - ground, j[2]] for k, j in joints.items()}
        for nm, mat, g in cap_and_glasses(c, top): out.append(m(nm, mat, move(g, [0, -ground, 0])))
        json.dump({"bones": bones, "joints": joints}, open(GEN / "athlete.json", "w"))
        return out
    for nm, mat, g in zip(("helmet", "glasses", "straps"), ("helmet", "lens", "black_plastic"), helmet_and_glasses(c, top)):
        g = move(g, H[:3, 3] + shift, rot=H[:3, :3]); out.append(m(nm, mat, g))
    info = {"bones": bones, "legs": rest, "bb": BB.tolist(), "crank": CRANK, "pedal_x": PEDAL_X, "wheel_radius": R, "hub_r": REAR.tolist(), "hub_f": FRONT.tolist(), "steer": [HEAD_B.tolist(), HEAD_T.tolist()]}
    json.dump(info, open(GEN / "rider.json", "w"))
    return out


def jersey_texture():
    """Colour masks: red = second colour, green = white, blue = dark lines. The game mixes each rider's own colours in."""
    S = 1024; im = Image.new("RGB", (S, S)); d = ImageDraw.Draw(im)
    for ox in (0, S // 2):
        for i in range(9):  # chest hoops that thin out towards the waist
            y = 420 + i * 44; h = max(3, 34 - i * 4); d.polygon([(ox, y + 60), (ox + S // 4, y), (ox + S // 2, y + 60), (ox + S // 2, y + 60 + h), (ox + S // 4, y + h), (ox, y + 60 + h)], fill=(255, 0, 0))
        d.rectangle([ox, 0, ox + S // 2, 250], fill=(255, 0, 0))
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 62)
    for cx in (S // 4, S * 3 // 4): d.text((cx, 372), "PULSE", font=font, anchor="mm", fill=(0, 255, 0))
    d.line([(S // 4, 0), (S // 4, S)], fill=(0, 0, 255), width=4)  # zip
    for x in (S * 3 // 4 - 118, S * 3 // 4 - 40, S * 3 // 4 + 40, S * 3 // 4 + 118): d.line([(x, 770), (x, 930)], fill=(0, 0, 255), width=3)
    d.line([(S * 3 // 4 - 118, 770), (S * 3 // 4 + 118, 770)], fill=(0, 0, 255), width=4)
    im.save(GEN / "jersey.png.bin", "PNG")


if __name__ == "__main__":
    write("rider.bin", bike() + rider()); write("athlete.bin", rider(stand=True)); jersey_texture()
    shutil.copy(ARA / "web/textures/skin_young_caucasian_male.jpg", GEN / "skin.jpg.bin")
