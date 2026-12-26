"""Paints every tiling texture. Noise is made in the frequency domain, so all of them repeat without seams."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from pack import GEN, smooth


def fnoise(n, lo, hi, seed, slope=1.0, aniso=(1, 1)):
    """Tileable noise with features between n/hi and n/lo pixels, scaled to 0..1."""
    rng = np.random.default_rng(seed); f = np.fft.rfft2(rng.standard_normal((n, n)))
    ky = np.fft.fftfreq(n)[:, None] * n * aniso[1]; kx = np.fft.rfftfreq(n)[None] * n * aniso[0]; k = np.hypot(kx, ky)
    f *= np.where((k >= lo) & (k <= hi), 1 / np.maximum(k, 1e-6) ** slope, 0); a = np.fft.irfft2(f, (n, n))
    a = (a - a.mean()) / a.std(); return np.clip(a / 5 + .5, 0, 1).astype("f4")


def cells(n, count, seed, k=2, stretch=(1, 1)):
    """Tileable Worley cells: distances to the nearest points and the nearest one's number."""
    rng = np.random.default_rng(seed); p = rng.random((count, 2)); q = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.mgrid[0:n, 0:n] / n; s = np.array(stretch, float)
    d, i = cKDTree(q * s).query(np.column_stack([x.ravel(), y.ravel()]) * s, k=k, workers=-1); return d.reshape(n, n, k), (i[:, 0] % count).reshape(n, n)


def save(name, rgb, height=None, bump=1.0, rough=None):
    a = np.clip(rgb, 0, 1); a = a if a.ndim == 3 else np.repeat(a[..., None], 3, 2)
    # alpha carries roughness
    al = np.full(a.shape[:2], .9) if rough is None else np.broadcast_to(np.clip(rough, 0, 1), a.shape[:2])
    Image.fromarray((np.dstack([a, al]) * 255).astype("u1"), "RGBA").save(GEN / (name + ".png.bin"), "PNG")
    if height is not None:
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * bump * height.shape[0] / 64; dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * bump * height.shape[0] / 64
        nn = np.dstack([-dx, dy, np.ones_like(dx)]); nn /= np.linalg.norm(nn, axis=2, keepdims=True)
        Image.fromarray(((nn * .5 + .5) * 255).astype("u1")).save(GEN / (name + "_n.png.bin"), "PNG")


def mix(a, b, t): return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def ground():
    n = 1024
    # Short turf: thousands of overlapping blades, plus clover and dry stalks.
    rng = np.random.default_rng(1); im = Image.new("RGB", (n, n), (44, 54, 20)); d = ImageDraw.Draw(im); hm = Image.new("L", (n, n), 40); dh = ImageDraw.Draw(hm)
    for i in range(26000):
        x, y = rng.random(2) * n; a = rng.random() * 2 * np.pi; L = rng.uniform(12, 34); g = rng.random(); t = i / 26000
        c = np.array([74, 88, 30]) * (.55 + .75 * t) + (np.array([60, 40, 18]) * (g > .9)) + rng.normal(0, 7, 3)
        e = (x + np.cos(a) * L, y + np.sin(a) * L); c = tuple(int(v) for v in np.clip(c, 0, 255))
        for ox in (-n, 0, n) if x < 40 or x > n - 40 else (0,):
            for oy in (-n, 0, n) if y < 40 or y > n - 40 else (0,):
                d.line([(x + ox, y + oy), (e[0] + ox, e[1] + oy)], fill=c, width=2); dh.line([(x + ox, y + oy), (e[0] + ox, e[1] + oy)], fill=int(60 + 190 * t), width=2)
    g = np.asarray(im, "f4") / 255; h = np.asarray(hm, "f4") / 255
    save("grass", g / g.mean((0, 1)) * .5, h, .35, .95)  # stored around mid-grey; the ground colour map tints it
    # Soil and leaf litter
    a, b = fnoise(n, 2, 60, 2), fnoise(n, 20, 400, 3, .6); w, wi = cells(n, 900, 4); lit = np.random.default_rng(5).random(900)[wi]
    s = .5 * (.7 + .5 * a) * (.7 + .6 * b); s = s * (1 + .35 * (lit - .5) * (w[..., 0] < .014)); save("soil", s, .5 * a + .6 * b, .8, .97)
    # Sand and shingle
    peb, pi = cells(n, 2600, 6); r = np.random.default_rng(7).random((2600, 3)); rnd = np.sqrt(np.clip(1 - (peb[..., 0] / np.maximum(peb[..., 1], 1e-6)) ** 2, 0, 1))
    tone = np.array([.62, .52, .39]) * (.6 + .65 * r[pi][..., :1]) + (r[pi] - .5) * .07; save("shingle", tone * (.35 + .65 * rnd[..., None]), rnd, .5, .75)
    rip = np.sin((np.mgrid[0:n, 0:n][0] / n * 14 + fnoise(n, 1, 6, 8) * 2.2) * 2 * np.pi) * .5 + .5; f = fnoise(n, 60, 500, 9, .3)
    save("sand", np.array([.72, .61, .44]) * (.86 + .10 * rip + .18 * f)[..., None], rip * .5 + f * .35, .35, .85)
    # Chalk: horizontal beds, flint bands, vertical weathering
    y = np.mgrid[0:n, 0:n][0] / n; wv = fnoise(n, 1, 8, 10); bed = np.abs(np.sin((y * 7 + wv * 1.1) * np.pi)) ** 6; cr = fnoise(n, 4, 200, 11, .9, (.4, 1)); big = fnoise(n, 2, 24, 12)
    fl, fi = cells(n, 700, 13); flint = (fl[..., 0] < .010) * (np.abs(((y * 3.5 + wv * .5) % 1) - .5) < .035)
    c = mix(np.array([.93, .92, .87]), np.array([.72, .69, .60]), np.clip(.55 * bed + .9 * np.clip(big - .5, 0, 1) + .8 * np.clip(.42 - cr, 0, 1) * 2, 0, 1)); c = mix(c, np.array([.22, .22, .23]), flint * .8)
    save("chalk", c, cr * 1.1 + big * .8 - bed * .35, 1.1, .92)


def road():
    n = 1024; d, i = cells(n, 9000, 21); r = np.random.default_rng(22).random(9000)[i]; st = np.clip(1 - d[..., 0] / np.maximum(d[..., 1], 1e-6), 0, 1)
    big = fnoise(n, 1, 6, 23); fine = fnoise(n, 50, 500, 24, .2)
    c = (.20 + .13 * r) * (.62 + .5 * st) * (.9 + .25 * big) + .05 * (fine - .5)
    e, _ = cells(n, 26, 25); wob = fnoise(n, 8, 200, 26, .8); crack = (e[..., 1] - e[..., 0] + (wob - .5) * .03 < .0022) & (fnoise(n, 1, 4, 27) > .56)
    c = np.where(crack, c * .45, c); save("asphalt", c[..., None] * np.array([1, 1.0, 1.01]), st * .8 * (.5 + .5 * r) - crack * .8, .45, .82 - .12 * big)
    # Paving slabs, 0.6 m on a 2.4 m tile
    y, x = np.mgrid[0:n, 0:n] / n; row = np.floor(y * 4); xx = (x * 4 + .5 * (row % 2)) % 4; ex = np.minimum(xx % 1, 1 - xx % 1); ey = np.minimum((y * 4) % 1, 1 - (y * 4) % 1)
    j = smooth(.008, .022, np.minimum(ex, ey)); sid = (row * 4 + np.floor(xx)).astype(int); tone = np.random.default_rng(28).uniform(.86, 1.08, 32)[sid]
    c = np.array([.50, .485, .45]) * (tone * (.85 + .3 * fine) * (.92 + .16 * big))[..., None] * (.45 + .55 * j)[..., None]; save("paving", c, j + .08 * fine, .5, .85)


def walls():
    n = 1024; y, x = np.mgrid[0:n, 0:n] / n; f = fnoise(n, 30, 500, 31, .4); b = fnoise(n, 1, 12, 32)
    # Brick, 1.8 m tile: 8 across, 24 courses
    r = np.floor(y * 24); xx = (x * 8 + .5 * (r % 2)) % 8; ex = np.minimum(xx % 1, 1 - xx % 1) / 8; ey = np.minimum((y * 24) % 1, 1 - (y * 24) % 1) / 24
    j = smooth(.0025, .0055, np.minimum(ex, ey)); t = np.random.default_rng(33).random((192, 1))[(r * 8 + np.floor(xx)).astype(int)]
    c = mix(np.array([.62, .58, .52]), np.array([1, 1, 1]) * 0, j) + (np.array([.42, .235, .17]) * (.7 + .5 * t) + np.array([.07, .05, .02]) * (t > .8)) * j[..., None]
    save("brick", c * (.82 + .36 * f[..., None]) * (.9 + .2 * b[..., None]), j + .15 * f, .6, .9)
    # Knapped flint set in mortar (the usual Sussex wall)
    d, i = cells(n, 620, 34, 2, (1, 1.25)); e = d[..., 1] - d[..., 0]; s = smooth(.004, .013, e); dome = np.clip(e * 34, 0, 1) ** .5; q = np.random.default_rng(35).random((620, 3))[i]
    c = mix(np.array([.70, .66, .58]), np.array([0, 0, 0]), s) + (np.array([.34, .34, .35]) * (.55 + 1.0 * q[..., :1]) + (q - .5) * .05 + .28 * (q[..., 1:2] > .78)) * s[..., None]
    save("flint", c * (.8 + .4 * f[..., None]), dome * s + .1 * f, .7, .82 - .2 * s)
    # Painted render
    c = np.ones((n, n)) * (.90 + .10 * f) * (.93 + .12 * b); streak = fnoise(n, 3, 120, 36, .8, (.06, 1)); save("render", c * (1 - .10 * np.clip(streak - .55, 0, 1) * 4), .5 * f + .2 * b, .25, .9)
    # Clay tile and slate, 2 m tile, 16 courses
    for name, base, seed, cols in (("tile", (.40, .215, .145), 41, 10), ("slate", (.24, .26, .30), 42, 8)):
        rng = np.random.default_rng(seed); r = np.floor(y * 16); xx = (x * cols + .5 * (r % 2)) % cols; v = (y * 16) % 1; t = rng.random((16 * cols, 3))[(r * cols + np.floor(xx)).astype(int)]
        ex = np.minimum(xx % 1, 1 - xx % 1); h = v * .8 + .1 * t[..., 0]; gap = smooth(.01, .05, ex) * smooth(.0, .10, 1 - v)
        c = np.array(base) * (.72 + .5 * t[..., :1]) + (t - .5) * .03; moss = np.clip(b - .56, 0, 1) * 3 * (name == "tile"); c = mix(c * (.45 + .55 * gap)[..., None], np.array([.24, .25, .10]), np.clip(moss, 0, .7))
        save(name, c * (.82 + .36 * f[..., None]), h * gap + .06 * f, .5, .8 if name == "tile" else .55)
    # Weathered boards, 8 to a 1.6 m tile
    k = np.floor(x * 8); t = np.random.default_rng(43).random(8)[k.astype(int)]; ex = np.minimum((x * 8) % 1, 1 - (x * 8) % 1); g = fnoise(n, 3, 400, 44, .5, (.05, .6))
    j = smooth(.01, .045, ex); save("wood", ((.72 + .35 * t) * (.62 + .7 * g) * (.35 + .65 * j)), j * .8 + g * .4, .5, .85)
    g = fnoise(n, 3, 120, 45, .9, (.22, 1)); g2 = fnoise(n, 20, 300, 46, .5, (.4, 1)); rid = np.abs(g - .5) * 2; save("bark", np.array([.36, .31, .25]) * (.35 + 1.1 * rid + .3 * g2)[..., None], rid + .3 * g2, 1.2, .95)
    w = fnoise(512, 2, 40, 51, 1.2); w2 = fnoise(512, 3, 90, 52, 1.0); save("waves", w, .6 * w + .4 * w2, 1.6)
    d, _ = cells(512, 160, 53); d2, _ = cells(512, 700, 54); foam = np.clip(1 - (d[..., 1] - d[..., 0]) * 26, 0, 1) * .7 + np.clip(1 - (d2[..., 1] - d2[..., 0]) * 50, 0, 1) * .5; save("foam", np.clip(foam, 0, 1))
    save("noise", np.dstack([fnoise(512, 2, 200, 61, 1.3), fnoise(512, 4, 250, 62, 1.0), fnoise(512, 1, 20, 63, 1.4)]))


def leaves():
    """Twigs of leaves on a clear background: 2 x 2 atlas, one column per tree family."""
    n = 512; atlas = Image.new("RGBA", (n * 2, n * 2))
    for col, (cbase, lsize, count, slim) in enumerate(((np.array([78, 100, 30]), 70, 150, .58), (np.array([86, 112, 38]), 52, 230, .42))):
        for row in range(2):
            rng = np.random.default_rng(70 + col * 2 + row); im = Image.new("RGBA", (n * 2, n * 2)); d = ImageDraw.Draw(im); N = n * 2
            stems = []
            for k in range(9):
                a = -np.pi / 2 + rng.uniform(-1.05, 1.05); L = rng.uniform(.55, .86) * N * (1 - .25 * abs(a + np.pi / 2)); p = np.array([N / 2, N * .97]); seg = [p]
                for s in range(9): a += rng.normal(0, .13); p = p + np.array([np.cos(a), np.sin(a)]) * L / 9; seg.append(p)
                stems.append(seg); d.line([tuple(q) for q in seg], fill=(70, 56, 36, 255), width=7, joint="curve")
            order = rng.random(count); order.sort()
            for t in order:
                seg = stems[rng.integers(9)]; i = rng.integers(2, 10); p = seg[min(i, 9)] + rng.normal(0, 26, 2); dirn = seg[min(i, 9)] - seg[min(i, 9) - 1]; a = np.arctan2(dirn[1], dirn[0]) + rng.choice([-1, 1]) * rng.uniform(.3, 1.3)
                L = lsize * 2 * rng.uniform(.75, 1.25); u = np.linspace(0, 1, 15); w = slim * .5 * np.sin(np.pi * u ** .8) * (1 + (.22 * np.sin(u * 22) if col == 0 else 0)); pts = np.concatenate([np.column_stack([u, w]), np.column_stack([u, -w])[::-1]]) * L
                c, s = np.cos(a), np.sin(a); pts = pts @ np.array([[c, s], [-s, c]]) + p; shade = .62 + .55 * t + rng.normal(0, .06); colr = cbase * shade + np.array([16, 6, -6]) * rng.random()
                d.polygon([tuple(q) for q in pts], fill=tuple(int(v) for v in np.clip(colr, 0, 255)) + (255,)); tip = p + np.array([c, s]) * L * .95; d.line([tuple(p), tuple(tip)], fill=tuple(int(v) for v in np.clip(colr * 1.25, 0, 255)) + (255,), width=3)
            im = im.resize((n, n), Image.LANCZOS); atlas.paste(im, (col * n, row * n))
    # Bleed colour into the clear area so edges don't go dark when shrunk.
    a = np.asarray(atlas); solid = a[..., 3] > 128; idx = distance_transform_edt(~solid, return_distances=False, return_indices=True); rgb = a[..., :3][idx[0], idx[1]]
    Image.fromarray(np.dstack([rgb, a[..., 3]])).save(GEN / "leaves.png.bin", "PNG")


def signs():
    from PIL import ImageFont
    im = Image.new("RGB", (2048, 220), (14, 38, 84)); d = ImageDraw.Draw(im); f = lambda s: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", s)
    d.text((1024, 88), "BRITISH COAST", font=f(118), anchor="mm", fill="white"); d.text((1024, 182), "START  /  FINISH", font=f(44), anchor="mm", fill=(255, 196, 60))
    for x0 in (0, 1848):
        for i in range(10):
            for j in range(11): d.rectangle([x0 + i * 20, j * 20, x0 + i * 20 + 19, j * 20 + 19], fill="white" if (i + j) % 2 else (20, 20, 24))
    im.save(GEN / "banner.png.bin", "PNG")


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as ex: [f.result() for f in [ex.submit(g) for g in (ground, road, walls, leaves, signs)]]
