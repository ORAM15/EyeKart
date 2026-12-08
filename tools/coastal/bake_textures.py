#!/usr/bin/env python3
"""Bake the far-hills strip and the cloud-shadow tile (clean-room).

Both textures are generated here from our own noise; nothing is copied
from the reference.

hills.png -- 2048x128 RGBA far-hills strip.  Four ridge layers, back to
front, each a ridgeline height profile from periodic value noise (so the
strip tiles horizontally along the coast) with its own hazy colour.
The alpha channel is the coverage: how much of the hills' colour covers
the sky (1 below the front ridge, 0 above all ridges, anti-aliased at
each ridgeline).  The renderer reads it as a skyline silhouette.

clouds.png -- 512x512 greyscale cloud-shadow tile.  Periodic fBm value
noise (tiles in both axes, so it tiles along the coast), soft-thresholded
into cloud blobs; 0 is clear sky, 255 is full shadow.  The renderer
slides it along the coast, a whole number of its own periods per loop.

Usage:
    python3 tools/coastal/bake_textures.py [--data assets/coastal/data]
"""

from __future__ import annotations

import argparse
import os

import numpy as np
from PIL import Image


# ---------------------------------------------------------------------------
# Periodic value noise (our own; tiles by construction)
# ---------------------------------------------------------------------------
def periodic_value_noise_1d(n_cells: int, x: np.ndarray, seed: int,
                            octaves: int = 3) -> np.ndarray:
    """Smooth 1-D noise, periodic over the domain of ``x``.

    ``x`` is in [0, 1).  Each octave doubles the number of control
    points (always an integer, so the field wraps exactly).
    """
    rng = np.random.default_rng(seed)
    out = np.zeros_like(x)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        n = n_cells * (2 ** o)
        vals = rng.random(n + 1)
        vals[-1] = vals[0]              # wrap: last control = first
        pos = x * n
        i0 = np.floor(pos).astype(int) % n
        i1 = (i0 + 1) % n
        frac = pos - np.floor(pos)
        smooth = frac * frac * (3.0 - 2.0 * frac)
        out += amp * (vals[i0] * (1.0 - smooth) + vals[i1] * smooth)
        total += amp
        amp *= 0.5
    return out / total


def periodic_value_noise_2d(n_cells: int, shape: tuple[int, int], seed: int,
                            octaves: int = 4) -> np.ndarray:
    """Smooth 2-D noise, periodic in both axes over ``shape``."""
    rng = np.random.default_rng(seed)
    ny, nx = shape
    yy, xx = np.mgrid[0:ny, 0:nx]
    x = xx / nx
    y = yy / ny
    out = np.zeros(shape)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        n = n_cells * (2 ** o)
        vals = rng.random((n + 1, n + 1))
        vals[-1, :] = vals[0, :]
        vals[:, -1] = vals[:, 0]
        px, py = x * n, y * n
        ix0 = np.floor(px).astype(int) % n
        iy0 = np.floor(py).astype(int) % n
        ix1, iy1 = (ix0 + 1) % n, (iy0 + 1) % n
        fx = px - np.floor(px)
        fy = py - np.floor(py)
        sx = fx * fx * (3.0 - 2.0 * fx)
        sy = fy * fy * (3.0 - 2.0 * fy)
        top = vals[iy0, ix0] * (1.0 - sx) + vals[iy0, ix1] * sx
        bot = vals[iy1, ix0] * (1.0 - sx) + vals[iy1, ix1] * sx
        out += amp * (top * (1.0 - sy) + bot * sy)
        total += amp
        amp *= 0.5
    return out / total


# ---------------------------------------------------------------------------
# Far hills
# ---------------------------------------------------------------------------
def bake_hills(path: str, width: int = 2048, height: int = 128) -> None:
    """Four ridges, back to front, composited with coverage alpha."""
    x = np.linspace(0.0, 1.0, width, endpoint=False)
    # (base height from the bottom, amplitude, colour) -- far to near.
    # Colours are hazy blue-greys; the far ridge is the palest.
    ridges = [
        (14, 26, (178, 190, 198)),
        (30, 32, (150, 165, 176)),
        (52, 36, (112, 130, 143)),
        (78, 38, (74, 92, 102)),
    ]
    img = np.zeros((height, width, 4), dtype=np.float64)
    for i, (base, amp, colour) in enumerate(ridges):
        prof = base + amp * periodic_value_noise_1d(
            6 + 2 * i, x, seed=1100 + i, octaves=3)
        # Second octave of finer detail on the near ridges.
        prof += (amp * 0.25) * (periodic_value_noise_1d(
            24 + 8 * i, x, seed=2100 + i, octaves=2) - 0.5)
        y = np.arange(height)[:, None]        # 0 = bottom row
        # Coverage of this ridge at each pixel: 1 below the ridgeline,
        # 0 above, with a ~1.5 px soft edge (anti-aliased silhouette).
        cov = np.clip((prof[None, :] - y) / 1.5 + 0.5, 0.0, 1.0)
        rgb = np.array(colour, dtype=np.float64)[None, None, :]
        img[..., :3] = rgb * cov[..., None] + img[..., :3] * (1.0 - cov[..., None])
        img[..., 3] = cov + img[..., 3] * (1.0 - cov)
    rgba = np.clip(np.round(img), 0, 255).astype(np.uint8)
    # PNG rows run top to bottom; our y = 0 is the bottom.
    Image.fromarray(rgba[::-1], mode="RGBA").save(path)


# ---------------------------------------------------------------------------
# Cloud shadows
# ---------------------------------------------------------------------------
def bake_clouds(path: str, size: int = 512) -> None:
    """Tileable greyscale cloud-shadow density, 0 = clear, 255 = shadow."""
    fbm = periodic_value_noise_2d(5, (size, size), seed=3300, octaves=4)
    # Soft-threshold into blobs: most of the tile is clear, with soft
    # cloud shadows covering roughly a third of it.
    shadow = np.clip((fbm - 0.46) / 0.26, 0.0, 1.0)
    shadow = shadow * shadow * (3.0 - 2.0 * shadow)
    Image.fromarray((shadow * 255).round().astype(np.uint8),
                    mode="L").save(path)


def main() -> None:
    ap = argparse.ArgumentParser(description="Bake coastal textures")
    ap.add_argument("--data", default="assets/coastal/data")
    args = ap.parse_args()
    os.makedirs(args.data, exist_ok=True)
    hills = os.path.join(args.data, "hills.png")
    clouds = os.path.join(args.data, "clouds.png")
    bake_hills(hills)
    bake_clouds(clouds)
    print(f"wrote {hills} ({os.path.getsize(hills)} bytes)")
    print(f"wrote {clouds} ({os.path.getsize(clouds)} bytes)")


if __name__ == "__main__":
    main()
