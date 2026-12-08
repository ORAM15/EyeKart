#!/usr/bin/env python3
"""Validate the packed dune data and render top-down heightmaps.

Reads the sampled keys (tools/coastal/.cache) and the packed files
(assets/coastal/data), checks the design's acceptance numbers and writes
heightmap renderings for eyeballing dune shapes.

Checks:
  (a) loop symmetry: final-lap keys vs previous-lap keys at the same
      phase (mean |dh|), and the loop seam (end of final lap vs start
      of final lap);
  (b) heights sane: max ~18 m, no NaN, nothing below the sea floor;
  (c) movement maps cover dune travel without saturating;
  (d) packed file size and gzip size;
  (e) wall-clock generation time (from run_stats.json / meta.json).

Renderings (PNG, sea on the left, along-coast vertical):
  heightmap_key{NN}.png -- top-down height, hillshaded, for 3 moments
  movement_key{NN}.png  -- the movement map for one key pair
  profile.png            -- cross-sections across the coast at 3 v

Usage:
    python3 tools/coastal/validate.py [--cache tools/coastal/.cache]
        [--data assets/coastal/data] [--out <dir for PNGs>]
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import struct

import numpy as np


def load_pack(data_dir: str):
    with open(os.path.join(data_dir, "dunes.bin"), "rb") as f:
        raw = f.read()
    assert raw[:7] == b"SPXDUN1", raw[:7]
    (w, h, keys, cell, loop, bay, h0, mrows, mcols) = struct.unpack_from(
        "<HHHffffHH", raw, 8)
    off = 64
    n = w * h
    q = np.frombuffer(raw, dtype="<u2", count=keys * n,
                      offset=off).reshape(keys, h, w)
    heights = q.astype(np.float64) / 1000.0 + h0
    off += keys * n * 2
    moves = np.frombuffer(raw, dtype="<i1", count=keys * mrows * mcols,
                          offset=off).reshape(keys, mrows, mcols)
    return heights, moves, dict(w=w, h=h, keys=keys, cell=cell, loop=loop,
                                bay=bay, h0=h0, mrows=mrows, mcols=mcols)


def render_heightmap(h: np.ndarray, path: str, title: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import LightSource, LinearSegmentedColormap
    # Sea on the left: x = across-coast (u), y = along-coast (v).
    # Colormap stops are normalized to [0, 1] over vmin..vmax (-2..20 m).
    img = h.T
    cmap = LinearSegmentedColormap.from_list("coast", [
        (0.0000, "#0b3d66"), (0.0682, "#14658f"), (0.0909, "#2fa08f"),
        (0.1091, "#c9b078"), (0.1591, "#c2a05e"), (0.2727, "#a97f46"),
        (0.4545, "#8a6234"), (0.6364, "#6f4c2c"), (0.8182, "#e8dcc0"),
        (1.0000, "#ffffff"),
    ])
    ls = LightSource(azdeg=250, altdeg=18)
    rgb = ls.shade(img, cmap=cmap, vmin=-2.0, vmax=20.0,
                   blend_mode="soft", vert_exag=1.0)
    fig, ax = plt.subplots(figsize=(7.2, 6.4), dpi=150)
    ax.imshow(rgb, origin="lower", aspect="auto")
    ax.set_title(title, fontsize=11)
    ax.set_xlabel("across coast (m, sea on the left)")
    ax.set_ylabel("along coast (m)")
    nx, ny = img.shape[1], img.shape[0]
    ax.set_xticks([0, nx // 4, nx // 2, 3 * nx // 4, nx - 1])
    ax.set_xticklabels(["0", "75", "150", "225", "300"])
    ax.set_yticks([0, ny // 4, ny // 2, 3 * ny // 4, ny - 1])
    ax.set_yticklabels(["0", "66", "132", "198", "264"])
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser(description="Validate packed dune data")
    ap.add_argument("--cache", default="tools/coastal/.cache")
    ap.add_argument("--data", default="assets/coastal/data")
    ap.add_argument("--out", default=None)
    ap.add_argument("--lap", type=int, default=6,
                    help="final lap number (keys_lap{lap} are the packed "
                         "keys; keys_lap{lap-1} the previous lap)")
    args = ap.parse_args()
    out = args.out or os.path.join(
        os.path.expanduser("~"),
        "workspace/eyekart-tests/go02-erosion/cleanroom/terrain")
    os.makedirs(out, exist_ok=True)

    heights, moves, hdr = load_pack(args.data)
    k5 = np.load(os.path.join(args.cache,
                              f"keys_lap{args.lap - 1}.npy")).astype(np.float64)
    k6 = np.load(os.path.join(args.cache,
                              f"keys_lap{args.lap}.npy")).astype(np.float64)
    final = np.load(os.path.join(args.cache, "final_state.npy")).astype(np.float64)
    import dune_model as dm
    ridged6 = np.stack([dm.ridge_pass(k) for k in k6])
    ridged5 = np.stack([dm.ridge_pass(k) for k in k5])

    report = {}
    # (a) loop symmetry
    lap_diff = np.abs(ridged6 - ridged5)
    report["lap_convergence_mean_abs_m"] = round(float(lap_diff.mean()), 4)
    report["lap_convergence_max_abs_m"] = round(float(lap_diff.max()), 3)
    report["lap_convergence_per_key_mean_m"] = [
        round(float(v), 4) for v in lap_diff.mean(axis=(1, 2))]
    seam = np.abs(final - ridged6[0])
    report["loop_seam_mean_abs_m"] = round(float(seam.mean()), 4)
    report["loop_seam_max_abs_m"] = round(float(seam.max()), 3)
    # The packed keys must equal the ridged lap-6 keys (quantisation aside).
    report["pack_vs_ridged_max_abs_m"] = round(
        float(np.abs(heights - ridged6).max()), 4)
    # (b) heights
    report["height_min_m"] = round(float(heights.min()), 3)
    report["height_max_m"] = round(float(heights.max()), 3)
    report["height_mean_m"] = round(float(heights.mean()), 3)
    report["nan_cells"] = int(np.isnan(heights).sum())
    report["below_floor_cells"] = int((heights < dm.SEA_FLOOR - 1e-9).sum())
    # Steepest slope left after the avalanche + ridge pass.
    gy, gx = np.gradient(heights[0], dm.DU, dm.DU)
    slope = np.sqrt(gx ** 2 + gy ** 2)
    report["max_slope_key0"] = round(float(slope.max()), 3)
    report["fraction_cells_above_repose"] = round(
        float((slope > dm.REPOSE).mean()), 4)
    # (c) movement maps
    report["movement_mean_abs_half_cells"] = round(float(np.abs(moves).mean()), 2)
    report["movement_max_abs_half_cells"] = int(np.abs(moves).max())
    report["movement_p99_abs_half_cells"] = int(
        np.percentile(np.abs(moves), 99))
    report["movement_fraction_at_limit"] = round(
        float((np.abs(moves) >= 33).mean()), 4)
    report["movement_fraction_zero"] = round(float((moves == 0).mean()), 4)
    # per-key-pair mean movement (cells) -- dune travel through the loop
    report["movement_mean_cells_per_pair"] = [
        round(float(np.abs(moves[k]).mean()) / 2.0, 2)
        for k in range(len(moves))]
    # (d) sizes
    raw = os.path.getsize(os.path.join(args.data, "dunes.bin"))
    gz = os.path.getsize(os.path.join(args.data, "dunes.bin.gz"))
    report["dunes_bin_bytes"] = raw
    report["dunes_bin_gz_bytes"] = gz
    report["gzip_ratio"] = round(gz / raw, 3)
    with open(os.path.join(args.data, "dunes.bin"), "rb") as f:
        report["dunes_bin_sha256"] = hashlib.sha256(f.read()).hexdigest()
    # (e) timing
    stats = json.load(open(os.path.join(args.cache, "run_stats.json")))
    report["generation_seconds"] = stats["total_seconds"]
    report["lap_stats"] = stats["lap_stats"]

    with open(os.path.join(out, "validation_numbers.json"), "w") as f:
        json.dump(report, f, indent=2)

    for k in (0, 10, 21):
        render_heightmap(
            ridged6[k],
            os.path.join(out, f"heightmap_key{k:02d}.png"),
            f"Dune field, key {k} of 32 (t = {k * 1.25:.2f} s of the 40 s loop)")
    # Movement map for one pair + a cross-section plot.
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(7.2, 6.4), dpi=150)
    im = ax.imshow(moves[10].T, origin="lower", cmap="RdBu_r",
                   vmin=-33, vmax=33, aspect="auto")
    ax.set_title("Movement map, key 10 -> 11 (half-cells, + = toward sea)")
    ax.set_xlabel("across-coast blocks (8 cells each)")
    ax.set_ylabel("along-coast blocks (8 cells each)")
    fig.colorbar(im, ax=ax, label="half-cells")
    fig.tight_layout()
    fig.savefig(os.path.join(out, "movement_key10.png"))
    plt.close(fig)

    fig, axes = plt.subplots(3, 1, figsize=(7.2, 6.0), dpi=150,
                             sharex=True)
    u_m = np.arange(dm.NU) * dm.DU
    for ax, v in zip(axes, (60, 176, 290)):
        for k, label in ((0, "key 0"), (10, "key 10"), (21, "key 21")):
            ax.plot(u_m, ridged6[k][:, v], label=label, linewidth=0.9)
        ax.set_ylabel("height (m)")
        ax.set_title(f"cross-section at along-coast v = {v} cells "
                     f"({v * dm.DU:.0f} m)")
        ax.grid(alpha=0.3)
    axes[0].legend(fontsize=8)
    axes[-1].set_xlabel("distance from the sea edge (m)")
    fig.tight_layout()
    fig.savefig(os.path.join(out, "profile.png"))
    plt.close(fig)

    print(json.dumps(report, indent=2))
    print("renderings in", out)


if __name__ == "__main__":
    main()
