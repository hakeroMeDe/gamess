"""Paints the two tileable hand-drawn textures the whole look is built on.

    python3 tools/paint_textures.py public/tex

brush.webp   R gouache strokes, G soft blotches, B dry-brush grain (all centred on 0.5)
clouds.webp  R cloud cover with hard painterly edges, G light on the cloud, B thin streaks
"""
import sys

import numpy as np
from PIL import Image

rng = np.random.default_rng(11)


def smooth(n, sx, sy, angle=0.0, power=1.0):
    """White noise through a periodic oriented Gaussian, normalised to zero mean and unit deviation."""
    fx, fy = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n))
    u, v = fx * np.cos(angle) + fy * np.sin(angle), fy * np.cos(angle) - fx * np.sin(angle)
    a = np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * np.exp(-2 * np.pi ** 2 * ((u * sx) ** 2 + (v * sy) ** 2)) ** power).real
    return (a - a.mean()) / a.std()


def fbm(n, slope, stretch):
    fx, fy = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n)
    f = np.hypot(fx * stretch, fy)
    f[0, 0] = 1e9
    a = np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * np.maximum(f, 2.0) ** -slope).real
    return (a - a.mean()) / a.std()


def box(a, r, dy, dx):
    """Mean over an (r+1)² window whose corner is at the pixel, in the quadrant (dy, dx)."""
    s = sum(np.roll(a, -dy * k, 0) for k in range(r + 1))
    return sum(np.roll(s, -dx * k, 1) for k in range(r + 1)) / (r + 1) ** 2


def kuwahara(layers, r):
    """Edge-preserving smear: every pixel takes the calmest of its four quadrants."""
    best, out = None, None
    for q in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        means = [box(a, r, *q) for a in layers]
        var = sum(box(a * a, r, *q) - m * m for a, m in zip(layers, means))
        if best is None:
            best, out = var, means
        else:
            pick = var < best
            best, out = np.where(pick, var, best), [np.where(pick, m, o) for m, o in zip(means, out)]
    return out


def save(path, *channels):
    Image.fromarray((np.clip(np.stack(channels, -1), 0, 1) * 255).astype(np.uint8)).save(path, quality=90)


N = 512
strokes = np.zeros((N, N))
for i, angle in enumerate((1.45, 1.75, 0.15, 1.2)):
    layer = np.tanh(smooth(N, 26, 2.2, angle) * 1.6)
    strokes = np.where(smooth(N, 34, 22, angle) > -0.2 + 0.25 * i, layer, strokes)
strokes = kuwahara([strokes], 2)[0]
grain = np.tanh(smooth(N, 7, 0.8, 1.5) * 1.2) * (smooth(N, 20, 14) > 0.2)
save(f'{sys.argv[1]}/brush.webp', 0.5 + 0.42 * strokes, 0.5 + 0.2 * fbm(N, 1.9, 1), 0.5 + 0.4 * grain)

N = 1024
wx, wy = fbm(N, 2.6, 1) * 34, fbm(N, 2.6, 1) * 20
iy, ix = np.mgrid[0:N, 0:N]
warp = lambda a, k=1: a[(iy + k * wy).astype(int) % N, (ix + k * wx).astype(int) % N]
base = warp(fbm(N, 1.75, 1.9))
cover = np.clip((base - 0.15) / 0.55, 0, 1)
light = np.clip(0.5 + 0.9 * (base - np.roll(base, 16, 0)), 0, 1)
cover, light = kuwahara([cover, light], 5)
cover, light = kuwahara([cover, light], 3)
streak = np.clip(warp(fbm(N, 1.5, 7), 0.6) * 0.9 - 0.7, 0, 1)
save(f'{sys.argv[1]}/clouds.webp', cover, light, kuwahara([streak], 2)[0])
