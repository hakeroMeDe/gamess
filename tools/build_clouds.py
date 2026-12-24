"""Paints public/tex/clouds.webp: an equirectangular cloud cover built from warped noise on the sphere.

    python3 tools/build_clouds.py public/tex/clouds.webp
"""
import sys

import numpy as np
from PIL import Image

W, H = 2048, 1024
rng = np.random.default_rng(7)
lon, lat = np.meshgrid(np.linspace(-np.pi, np.pi, W, False), np.linspace(np.pi / 2, -np.pi / 2, H))
sphere = np.stack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)], -1).astype(np.float32)


def noise(p):
    """Trilinear value noise on a 64³ lattice, in [-1, 1]."""
    i = np.floor(p).astype(int)
    f = p - i
    f = f * f * (3 - 2 * f)
    total = 0
    for c in np.ndindex(2, 2, 2):
        w = np.prod(np.where(c, f, 1 - f), -1)
        total = total + w * lattice[tuple(((i + c) % 64)[..., k] for k in range(3))]
    return total


def fbm(p, octaves):
    return sum(0.55 ** o * noise(p * 2.03 ** o + 17 * o) for o in range(octaves))


lattice = rng.uniform(-1, 1, (64, 64, 64)).astype(np.float32)
p = sphere.copy()
# Cyclones: rotate the sampling domain around random mid-latitude centres.
for _ in range(16):
    la, lo = np.radians(rng.uniform(18, 62)) * rng.choice([-1, 1]), rng.uniform(-np.pi, np.pi)
    c = np.array([np.cos(la) * np.cos(lo), np.sin(la), np.cos(la) * np.sin(lo)])
    a = 3.2 * np.sign(la) * np.exp(-(((p - c) ** 2).sum(-1)) / rng.uniform(0.02, 0.07))[..., None]
    p = p * np.cos(a) + np.cross(c, p) * np.sin(a) + c * (p @ c)[..., None] * (1 - np.cos(a))
q = p * [2.6, 5.2, 2.6]
warp = np.stack([fbm(q + o, 4) for o in (3.1, 11.7, 29.3)], -1)
large = fbm(q + 1.1 * warp, 8)
wisps = 1 - np.abs(fbm(p * [9, 20, 9] + 2.4 * warp, 6))
bands = 0.16 * np.cos(6 * lat) + 0.08 * np.cos(2 * lat)
cover = np.clip((large + bands + 0.35 * (wisps - 0.6) - 0.02) / 0.75, 0, 1) ** 0.8
Image.fromarray((cover * 255).astype(np.uint8)).save(sys.argv[1], quality=88)
