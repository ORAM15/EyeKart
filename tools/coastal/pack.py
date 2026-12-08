#!/usr/bin/env python3
"""Pack sampled dune keys into assets/coastal/data/dunes.bin(.gz) + meta.json.

Format (design section 5; this file is the definition of the format)
--------------------------------------------------------------------
dunes.bin, little-endian, 64-byte header:
    bytes  0..6   magic  b"SPXDUN1"
    byte   7      version 1
    bytes  8..9   W    uint16   grid width  (along-coast cells, 352)
    bytes 10..11  H    uint16   grid height (across-coast cells, 400)
    bytes 12..13  keys uint16   number of height keys (32)
    bytes 14..17  cell float32  metres per cell (0.75)
    bytes 18..21  loop float32  loop length, seconds (40)
    bytes 22..25  bay  float32  bay length, metres (60)
    bytes 26..29  h0   float32  height offset, metres (-4.0)
    bytes 30..31  mrows uint16  movement-map rows    (across-coast blocks, 50)
    bytes 32..33  mcols uint16  movement-map columns (along-coast blocks, 44)
    bytes 34..63  reserved, zero
  then, per key (32 of them):
    H*W uint16 heights, row-major, axis 0 = across-coast (row 0 = sea
    edge), axis 1 = along-coast.  Stored value = round((h - h0) * 1000),
    i.e. millimetre units above h0.
  then, per key-pair (32 of them, pair k is key k -> key (k+1) % 32):
    mrows*mcols int8 movement values, row-major, same block layout as
    the heights (8x8 cells per block).  Units are half-cells along the
    across-coast axis, positive toward the sea (decreasing row index),
    range -33..+33 (+-16.5 cells).  The GPU interpolates with
        h(x, t) = mix(key_k(x + d*f), key_{k+1}(x - d*(1-f)), f)
    where d is the block move in cells and f how far between the keys.

Movement maps are found the way the notes describe: for every 8x8 block,
try every half-cell offset from -16.5 to +16.5 cells, keep the offset with
the smallest mean squared error between key k shifted by that offset and
key k+1, fit a parabola through the errors of its neighbours, and store
the refined offset rounded to the nearest half-cell.  (The notes search
0..16.5 cells downwind only; we search +-16.5 so a block whose best match
is a small upwind shift is not forced to zero.)

The dunes are drawn 1.25x taller than computed (an artistic choice from
the notes); that exaggeration is NOT baked into the keys -- it lives in
the renderer and is recorded in meta.json.

Ridge shaping (tools/coastal/dune_model.py: ridge_pass) is applied to
each key before packing, so the packed keys are the ridged ones.

Usage:
    python3 tools/coastal/pack.py [--cache tools/coastal/.cache]
        [--data assets/coastal/data]
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import time

import numpy as np

import dune_model

MAGIC = b"SPXDUN1"
VERSION = 1
HEADER_BYTES = 64
H0 = -4.0            # metres; stored = round((h - H0) * 1000)
BLOCK = 8            # cells per movement-map block
MAX_HALF = 33        # +-33 half-cells = +-16.5 cells


# ---------------------------------------------------------------------------
# Movement maps
# ---------------------------------------------------------------------------
def _shift_u(arr: np.ndarray, cells: float) -> np.ndarray:
    """Sample ``arr`` at rows shifted by ``cells`` toward the sea.

    Returns out[u] = arr[u + cells] (positive ``cells`` looks inland),
    with edge replication where the shift runs off the grid.  ``cells``
    may be a half-integer; linear interpolation is used then.
    """
    n = arr.shape[0]
    lo = int(np.floor(cells))
    frac = cells - lo
    def integer_shift(m: int) -> np.ndarray:
        out = np.empty_like(arr)
        if m >= 0:
            take = n - m
            if take > 0:
                out[:take] = arr[m:]
            out[take:] = arr[-1]
        else:
            take = n + m
            if take > 0:
                out[-m:] = arr[:take]
            out[:-m] = arr[0]
        return out
    a = integer_shift(lo)
    if frac == 0.0:
        return a
    b = integer_shift(lo + 1)
    return (1.0 - frac) * a + frac * b


def movement_map(key_a: np.ndarray, key_b: np.ndarray) -> np.ndarray:
    """Best half-cell move (toward the sea positive) per 8x8 block.

    key_b[u] ~= key_a[u + d]: the shape now at u came from u + d, i.e. it
    moved d cells toward the sea.  Error for candidate d is the mean
    squared difference between key_a shifted by d and key_b, per block.
    """
    nu, nv = key_a.shape
    assert nu % BLOCK == 0 and nv % BLOCK == 0
    br, bc = nu // BLOCK, nv // BLOCK
    offsets = np.arange(-MAX_HALF, MAX_HALF + 1)          # half-cells
    errors = np.empty((len(offsets), br, bc), dtype=np.float64)
    a32 = key_a.astype(np.float32)
    b32 = key_b.astype(np.float32)
    for i, j in enumerate(offsets):
        pred = _shift_u(a32, j / 2.0)
        diff = pred - b32
        errors[i] = (diff.reshape(br, BLOCK, bc, BLOCK) ** 2).mean(axis=(1, 3))
    best = np.argmin(errors, axis=0)
    # Parabola through the neighbours of the best offset, for sub
    # half-cell refinement; clamped to +-0.5 half-cells.  (best is an
    # index into offsets; the stored value is the offset itself.)
    refined = offsets[best].astype(np.float64)
    interior = (best > 0) & (best < len(offsets) - 1)
    if interior.any():
        idx = np.where(interior)
        e0 = errors[best[idx] - 1, idx[0], idx[1]]
        e1 = errors[best[idx], idx[0], idx[1]]
        e2 = errors[best[idx] + 1, idx[0], idx[1]]
        denom = e0 - 2.0 * e1 + e2
        delta = np.where(np.abs(denom) > 1e-12,
                         0.5 * (e0 - e2) / np.where(np.abs(denom) > 1e-12,
                                                    denom, 1.0), 0.0)
        refined[idx] = offsets[best[idx]] + np.clip(delta, -0.5, 0.5)
    stored = np.clip(np.round(refined), -MAX_HALF, MAX_HALF).astype(np.int8)
    return stored


# ---------------------------------------------------------------------------
# Packing
# ---------------------------------------------------------------------------
def pack(cache_dir: str, data_dir: str, lap: int = 6,
         verbose: bool = True) -> dict:
    t0 = time.time()
    import struct
    keys = np.load(os.path.join(cache_dir, f"keys_lap{lap}.npy"))
    assert keys.shape == (dune_model.KEYS_PER_LAP, dune_model.NU, dune_model.NV), \
        keys.shape
    # Ridge shaping, per key (the notes' order: laps, keys, ridges, pack).
    t_ridge = time.time()
    ridged = np.stack([dune_model.ridge_pass(k.astype(np.float64))
                       for k in keys]).astype(np.float32)
    ridge_s = time.time() - t_ridge
    # Movement maps between consecutive ridged keys (wrap pair included).
    t_move = time.time()
    moves = np.stack([
        movement_map(ridged[k], ridged[(k + 1) % len(ridged)])
        for k in range(len(ridged))
    ])
    move_s = time.time() - t_move
    assert moves.shape == (len(ridged), dune_model.NU // BLOCK,
                           dune_model.NV // BLOCK), moves.shape
    # Quantize heights to millimetres above H0.
    q = np.clip(np.round((ridged.astype(np.float64) - H0) * 1000.0),
                0, 65535).astype("<u2")
    header = bytearray(HEADER_BYTES)
    header[0:7] = MAGIC
    header[7] = VERSION
    struct.pack_into("<HHHfff fHH", header, 8,
                     dune_model.NV, dune_model.NU, len(ridged),
                     dune_model.DU, dune_model.LOOP_SECONDS,
                     dune_model.BAY_METRES, H0,
                     dune_model.NU // BLOCK, dune_model.NV // BLOCK)
    body = bytes(header) + q.tobytes(order="C") + moves.astype("<i1").tobytes(order="C")
    raw_path = os.path.join(data_dir, "dunes.bin")
    gz_path = raw_path + ".gz"
    os.makedirs(data_dir, exist_ok=True)
    with open(raw_path, "wb") as f:
        f.write(body)
    with open(raw_path, "rb") as f_in, gzip.open(gz_path, "wb", compresslevel=9) as f_out:
        f_out.write(f_in.read())
    sha_raw = hashlib.sha256(body).hexdigest()
    with open(gz_path, "rb") as f:
        sha_gz = hashlib.sha256(f.read()).hexdigest()
    stats = json.load(open(os.path.join(cache_dir, "run_stats.json")))
    meta = {
        "format": "SPXDUN1",
        "version": VERSION,
        "grid": {"width_cells": dune_model.NV, "height_cells": dune_model.NU,
                 "cell_metres": dune_model.DU,
                 "width_metres": dune_model.NV * dune_model.DU,
                 "height_metres": dune_model.NU * dune_model.DU},
        "keys": len(ridged),
        "loop_seconds": dune_model.LOOP_SECONDS,
        "bay_metres": dune_model.BAY_METRES,
        "movement_map": {
            "block_cells": BLOCK,
            "rows": dune_model.NU // BLOCK,
            "cols": dune_model.NV // BLOCK,
            "units": "half-cells along the across-coast axis",
            "sign": "positive toward the sea (decreasing row index)",
            "range_half_cells": [-MAX_HALF, MAX_HALF],
        },
        "height_offset_metres": H0,
        "height_units": "millimetres above height_offset_metres, uint16 LE",
        "heights_metres": {
            "min": round(float(ridged.min()), 3),
            "max": round(float(ridged.max()), 3),
            "mean": round(float(ridged.mean()), 3),
        },
        "draw_time_exaggeration": 1.25,
        "draw_time_exaggeration_note":
            "Dunes are drawn 1.25x taller than computed; the factor is "
            "NOT baked into these keys, it is applied by the renderer.",
        "files": {
            "dunes.bin_bytes": len(body),
            "dunes.bin.gz_bytes": os.path.getsize(gz_path),
            "dunes.bin_sha256": sha_raw,
            "dunes.bin.gz_sha256": sha_gz,
        },
        "movement_stats": {
            "mean_abs_half_cells": round(float(np.abs(moves).mean()), 2),
            "max_abs_half_cells": int(np.abs(moves).max()),
            "p99_abs_half_cells": int(np.percentile(np.abs(moves), 99)),
            "fraction_at_limit": round(
                float((np.abs(moves) >= MAX_HALF).mean()), 4),
            "fraction_zero": round(float((moves == 0).mean()), 4),
        },
        "generation": {
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "model": "tools/coastal/dune_model.py",
            "pack": "tools/coastal/pack.py",
            "run_stats": stats,
            "ridge_seconds": round(ridge_s, 1),
            "movement_seconds": round(move_s, 1),
            "pack_seconds": round(time.time() - t0, 1),
        },
        "provenance":
            "Generated by tools/coastal/dune_model.py, our own "
            "implementation of the simplified continuum dune model "
            "(Kroy/Sauermann/Herrmann minimal model) from the public "
            "technical description at "
            "https://akella.github.io/codevember-2026/19/coast-notes.html. "
            "No code, shader, packed data or asset from the reference "
            "repository was copied, fetched, read or inspected.",
    }
    with open(os.path.join(data_dir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=2)
    if verbose:
        print(f"packed {len(body)} bytes raw, "
              f"{os.path.getsize(gz_path)} bytes gzipped "
              f"({os.path.getsize(gz_path) / len(body):.1%})")
        print(f"heights {ridged.min():.2f}..{ridged.max():.2f} m, "
              f"moves |d| mean {np.abs(moves).mean():.2f} half-cells, "
              f"max {np.abs(moves).max()}, at-limit "
              f"{(np.abs(moves) >= MAX_HALF).mean():.2%}")
    return meta


def main() -> None:
    ap = argparse.ArgumentParser(description="Pack dune keys (clean-room)")
    ap.add_argument("--cache", default="tools/coastal/.cache")
    ap.add_argument("--data", default="assets/coastal/data")
    ap.add_argument("--lap", type=int, default=6)
    args = ap.parse_args()
    pack(args.cache, args.data, lap=args.lap)


if __name__ == "__main__":
    main()
