"""Swaps the painted textures for photo scans from Poly Haven (CC0). Run after textures.py.

Each scan is shifted to the average colour of the painted texture it replaces, so tints in the shaders still fit.
"""
import subprocess, tempfile, pathlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from pack import GEN

URL = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{size}/{scan}/{scan}_{kind}_{size}.jpg"
# our name: scan, size, how much of its own colour variation to keep
SCANS = {
    "asphalt": ("asphalt_01", "2k", 0.3), "paving": ("concrete_pavement", "1k", 0.8), "grass": ("sparse_grass", "1k", 0.0),
    "shingle": ("ganges_river_pebbles", "1k", 1.0), "sand": ("coast_sand_01", "1k", 0.6), "soil": ("farm_soil", "1k", 1.0),
    "chalk": ("marble_cliff_01", "2k", 0.12), "brick": ("brick_wall_005", "1k", 1.0), "slate": ("roof_slates_02", "1k", 0.6),
    "tile": ("roof_tiles_14", "1k", 0.6), "render": ("painted_plaster_wall", "1k", 0.0), "wood": ("white_planks_clean", "1k", 0.0),
    "bark": ("bark_brown_02", "1k", 0.5),
}


def fetch(folder, scan, kind, size):
    path = folder / f"{scan}_{kind}.jpg"
    subprocess.run(["curl", "-sSf", "--retry", "3", "-A", "asset-fetch", "-o", path, URL.format(scan=scan, kind=kind, size=size)], check=True)
    return Image.open(path)


def swap(folder, name):
    scan, size, own = SCANS[name]
    colour, normal, rough = (fetch(folder, scan, k, size) for k in ("diff", "nor_gl", "rough"))
    old = GEN / (name + ".png.bin")
    want = ((np.asarray(Image.open(old).convert("RGB")) / 255) ** 2.2).reshape(-1, 3).mean(0)
    a = np.asarray(colour.convert("RGB"), np.float32) / 255
    grey = a.mean(2, keepdims=True)
    a = grey + (a - grey) * own
    a = np.clip(a * (want / (a ** 2.2).reshape(-1, 3).mean(0)) ** (1 / 2.2), 0, 1) # match in linear light
    out = np.dstack([a * 255, np.asarray(rough.convert("L"), np.float32)]).astype("u1")
    Image.fromarray(out, "RGBA").save(old, "PNG")
    normal.convert("RGB").save(GEN / (name + "_n.png.bin"), "PNG")
    return name


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as t, ThreadPoolExecutor(4) as pool:
        print("scans:", *pool.map(lambda n: swap(pathlib.Path(t), n), SCANS))
