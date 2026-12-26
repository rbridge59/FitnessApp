"""Run by Blender: grows trees with its Sapling add-on and dumps bark and leaf-card arrays for trees.py."""
import bpy, sys, os, random, math
import numpy as np
out = sys.argv[sys.argv.index("--") + 1]
import addon_utils
addon_utils.enable("add_curve_sapling", default_set=True)

KINDS = {
    "oak": dict(shape='1', levels=3, length=(1, .42, .55, .4), lengthV=(.05, .1, .1, 0), branches=(0, 34, 16, 0), curveRes=(8, 6, 4, 1), curve=(0, -35, -30, 0), curveV=(35, 70, 60, 0),
                downAngle=(90, 62, 48, 45), baseSize=.24, baseSplits=2, segSplits=(.25, .25, .1, 0), splitAngle=(24, 22, 20, 0), splitAngleV=(6, 8, 5, 0), scale=10.5, scaleV=0, ratio=.026, ratioPower=1.25, minRadius=.004,
                bend=0, attractUp=(0, .25, .1, 0), taper=(1, 1, 1, 1), rootFlare=1.35),
    "ash": dict(shape='4', levels=3, length=(1, .33, .5, .4), lengthV=(.05, .06, .1, 0), branches=(0, 38, 14, 0), curveRes=(9, 5, 4, 1), curve=(0, -28, -20, 0), curveV=(18, 45, 50, 0),
                downAngle=(90, 48, 45, 45), baseSize=.22, baseSplits=0, segSplits=(.12, .2, .1, 0), splitAngle=(14, 18, 18, 0), splitAngleV=(4, 6, 5, 0), scale=13.5, scaleV=0, ratio=.017, ratioPower=1.3, minRadius=.004,
                attractUp=(0, .7, .4, 0), taper=(1, 1, 1, 1), rootFlare=1.25),
    "hawthorn": dict(shape='1', levels=3, length=(1, .5, .5, .4), lengthV=(.1, .15, .1, 0), branches=(0, 26, 12, 0), curveRes=(6, 5, 3, 1), curve=(12, -25, -25, 0), curveV=(60, 90, 80, 0),
                downAngle=(90, 65, 50, 45), baseSize=.14, baseSplits=2, segSplits=(.3, .2, .1, 0), splitAngle=(30, 25, 20, 0), splitAngleV=(8, 8, 5, 0), scale=4.2, scaleV=0, ratio=.03, ratioPower=1.2, minRadius=.004,
                attractUp=(0, .3, 0, 0), taper=(1, 1, 1, 1), rootFlare=1.2),
}
data = {}
for kind, k in KINDS.items():
    for seed in (1, 2):
        bpy.ops.wm.read_factory_settings(use_empty=True); addon_utils.enable("add_curve_sapling", default_set=True)
        args = dict(do_update=True, bevel=True, bevelRes=1, resU=2, seed=seed * 7, showLeaves=False, useArm=False, prune=False, handleType='0', nrings=0, rotate=(99.5, 137.5, 137.5, 137.5), rotateV=(15, 20, 25, 0), downAngleV=(0, 12, 14, 10), scale0=1.0, scaleV0=0)
        args.update(k); bpy.ops.curve.tree_add(**args)
        ob = next(o for o in bpy.data.objects if o.type == 'CURVE')
        # twig ends and the outer half of every small branch carry leaves
        tips = []
        for sp in ob.data.splines:
            pts = [(p.co[:3], p.radius) for p in (sp.bezier_points if sp.type == 'BEZIER' else sp.points)]
            r0 = pts[0][1]
            if r0 > .035 * (k["scale"] / 10): continue
            for i in range(1, len(pts)):
                a, b = np.array(pts[i - 1][0]), np.array(pts[i][0]); d = b - a
                tips += [np.r_[a + d * f, d / (np.linalg.norm(d) + 1e-9)] for f in (.5, 1.0)]
        for lod, (bev, res) in enumerate(((1, 2), (0, 1))):
            ob.data.bevel_resolution = bev; ob.data.resolution_u = res
            dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = ob.evaluated_get(dg).to_mesh(); me.calc_loop_triangles()
            v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('vertices', t)
            data[f"{kind}{seed}_bark{lod}_v"], data[f"{kind}{seed}_bark{lod}_t"] = v.reshape(-1, 3), t
        data[f"{kind}{seed}_tips"] = np.array(tips, 'f')
        print("TREE", kind, seed, len(v) // 3, len(t) // 3, len(tips), v.reshape(-1, 3).min(0), v.reshape(-1, 3).max(0))
np.savez(out, **data)
