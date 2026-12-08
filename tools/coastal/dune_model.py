#!/usr/bin/env python3
"""Clean-room offline dune / terrain model for the Spexlens coastal entrance.

Provenance
----------
Written from scratch for the GO 02 REVISED clean-room coastal entrance
(design: ~/workspace/eyekart-tests/go02-erosion/cleanroom/DESIGN.md).
The ONLY reference material used was the public technical description at
https://akella.github.io/codevember-2026/19/coast-notes.html plus general
knowledge and the published methods it cites (Kroy / Sauermann / Herrmann
minimal dune model 2001/2002). No code, shader, packed data or asset from
the reference repository was copied, fetched, read or inspected, and the
rejected Through-the-Lens implementation (PR #120) was not consulted.

Model (our own implementation of the simplified continuum dune model)
----------------------------------------------------------------------
Grid: NU x NV cells at DU metres. Axis 0 (``u``) runs ACROSS the coast:
index 0 is the sea edge, index NU-1 is far inland. Axis 1 (``v``) runs
ALONG the coast and is periodic (period NV*DU = 264 m). The wind blows
off the land, i.e. downwind is decreasing ``u`` (toward the sea). Sand
enters far inland in 11 pulses per lap and dunes migrate seaward until
the sea cuts them back.

Each step does the five moves described in the notes, in order:

1. Shelter.  The wind shelter envelope falls 0.14 m for every metre
   downwind of a crest:  E(u) = max over upwind u' of h(u') - 0.14*(u'-u).
   Ground below the envelope feels no wind.  Computed exactly with a
   reverse cumulative maximum (no scan loop).
2. Wind stress over the hills, in Fourier space, on the envelope:
       tau(k) = 1 + |kx|/|k| * (A*|kx| + i*B*kx) * E(k),  A=4, B=2.5
   where kx is the wavenumber ALONG THE WIND (downwind positive) and k
   is the DISCRETE wavenumber in cycles per cell -- the reading that
   makes the perturbation scale with the dune slope H/lambda, as in
   Jackson-Hunt, and keeps tau in the physical range (~0.5..2.5).  With
   kx in radians per metre the perturbation is ~6x too large and the
   model blows up (measured: tau to 6.8, flux to 33, field destroyed).
   Our u axis points UPWIND (index grows inland), so kx = -ku and the
   odd (B) term changes sign; that puts the stress maximum slightly
   upwind of each crest, which is what makes a dune grow.  The field is
   mirror-padded along ``u`` before the FFT (the across-coast direction
   is not periodic) and sliced back afterwards.
3. Sand flux.  The saturated flux follows
       q_s = tau**1.5 * (1 - tau_c/tau) / (1 - tau_c),  tau_c = 0.5
   (zero where tau <= tau_c, where sheltered, or under water).  The
   carried flux relaxes toward q_s over the saturation length l_s = 2 m:
       dq/dx = (q_s - q) / l_s          (x downwind)
   integrated exactly cell by cell from the upwind (inland) edge, where
   the airborne flux is zero.  Height changes by mass conservation,
   dh = S * (Q_in - Q_out) / DU, with S the tunable step scale that
   absorbs the (picture-tuned) wind strength / flux magnitude.
4. Slides.  Where the slope exceeds tan(32 deg) = 0.62, sand is relaxed
   downhill with a Jacobi pass (two passes per step).
5. The sea.  dh = -eat * reach * (h - floor), where reach is largest at
   the water's edge and falls off with distance from the shoreline (the
   waves' reach, ~4 m) and with height above the water (so a dune face
   is undercut at its toe and the slope above then slides after it).
   Stretches of coast that stand furthest out to sea (headlands) are
   cut hardest.  The floor is the seabed; erosion can never take ground
   below it.

Loop symmetry: the 11 sand pulses have the same timing and the same
along-coast profile every lap, so the forcing is lap-periodic and the
field settles into the same rhythm.  The last laps additionally lean 12%
on the lap before them (the end state of a lap is blended 12% toward the
previous lap's end state), which settles what is left.

Ridge shaping (a separate pass, applied to each sampled key, not during
the laps): the model gives sharp edges but domed tops, so the ground
behind the brink of dunes above ~4 m is raised by up to 1.8 m toward the
line that carries the steep lee face on up at its own slope, with a
smooth taper so no cliff is left.  Only dunes above ~4 m get it (the
amount ramps in smoothly between 4 m and 6 m).

The 1.25x draw-time dune exaggeration is NOT baked into the data; it is
a renderer-side choice recorded in meta.json.

Outputs (see pack.py for the packed form):
    keys_lap{lap-1}.npy, keys_lap{lap}.npy  -- float32 (32, NU, NV) sampled keys
    run_stats.json                -- per-lap diagnostics

Usage:
    python3 dune_model.py [--laps 6] [--steps 2240] [--seed 7]
        [--step-scale 0.2] [--eat 0.0035] [--pulse-amp 1.0]
        [--out tools/coastal/.cache]
"""

from __future__ import annotations

import argparse
import json
import os
import time

import numpy as np
from scipy.signal import lfilter

# --------------------------------------------------------------------------
# Fixed contract (design section 3 / 5)
# --------------------------------------------------------------------------
NU, NV = 400, 352            # cells: across-coast x along-coast
DU = 0.75                    # metres per cell
STEPS_PER_LAP = 2240
LAPS = 6
KEYS_PER_LAP = 32            # one key every 70 steps
KEY_STRIDE = STEPS_PER_LAP // KEYS_PER_LAP   # 70
LOOP_SECONDS = 40.0
BAY_METRES = 60.0

# --------------------------------------------------------------------------
# Model constants (from the notes; the step scale / eat / pulse amplitude
# are the picture-tuned knobs, see "Tuning" below)
# --------------------------------------------------------------------------
SHELTER_SLOPE = 0.14         # envelope falls 0.14 m per metre downwind
STRESS_A = 4.0
STRESS_B = 2.5
TAU_C = 0.5                  # threshold shear stress for transport
SAT_LEN = 2.0                # saturation length, metres
REPOSE = 0.62                # tan(32 deg), angle of repose
SEA_LEVEL = 0.0
SEA_FLOOR = -2.0             # seabed; erosion never goes below this
REACH_DIST = 4.0             # metres; erosion falls off this far from shore
                              # (a 12 m reach was tried: it eroded the whole
                              # low field and the sea advanced 200 m inland
                              # in one lap, so it was reverted)
REACH_HEIGHT = 2.5           # metres; erosion falls off this high above water
N_PULSES = 11                # sand pulses per lap
PULSE_BAND = (355, 395)      # u indices where pulse sand is added
LEAN_LAPS = (3, 4, 5)        # laps after which the end state leans 12%
LEAN = 0.12

# Tuning knobs (defaults measured during development; see README.md)
STEP_SCALE = 0.20            # S: height change per step per unit flux
EAT = 0.0035                 # per-step sea-erosion rate at reach = 1
PULSE_AMP = 1.40             # metres of sand at the peak of a pulse


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def smoothstep(a: float, b: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def initial_field(seed: int = 7) -> np.ndarray:
    """Beach profile + smooth seeding noise.

    Sea floor -2 m out to 22.5 m, shoreface up to the waterline at
    33.75 m, beach rising to 1.2 m at 67.5 m, then a gentle inland rise
    to ~2.1 m at the far edge.  Noise is a sum of random sinusoids with
    integer wavenumbers along the (periodic) coast and smooth variation
    across it, normalised to 0.3 m RMS, so the dune instability has
    something to amplify.
    """
    rng = np.random.default_rng(seed)
    u_m = np.arange(NU) * DU
    v_m = np.arange(NV) * DU
    base = np.interp(
        u_m,
        [0.0, 22.5, 33.75, 67.5, 300.0],
        [SEA_FLOOR, SEA_FLOOR, 0.0, 1.2, 2.13],
    )
    h = np.repeat(base[:, None], NV, axis=1).astype(np.float64)
    noise = np.zeros((NU, NV))
    for _ in range(28):
        m_v = int(rng.integers(1, 9))            # along-coast wavenumber
        lam_u = float(rng.uniform(10.0, 60.0))   # across-coast wavelength
        amp = 1.0 / (1.0 + 300.0 / lam_u)
        ph = float(rng.uniform(0.0, 2.0 * np.pi))
        noise += amp * np.cos(
            2.0 * np.pi * (m_v * v_m[None, :] / (NV * DU)
                           + u_m[:, None] / lam_u) + ph
        )
    # A few long undulations so the field is not perfectly uniform.
    for _ in range(4):
        m_v = int(rng.integers(1, 4))
        lam_u = float(rng.uniform(80.0, 200.0))
        ph = float(rng.uniform(0.0, 2.0 * np.pi))
        noise += 0.6 * np.cos(
            2.0 * np.pi * (m_v * v_m[None, :] / (NV * DU)
                           + u_m[:, None] / lam_u) + ph
        )
    rms = float(np.sqrt(np.mean(noise ** 2)))
    h += (0.30 / rms) * noise
    # Keep the sea floor flat: no noise where the water is deep.
    h[:28, :] = SEA_FLOOR
    return h


def pulse_profile(seed: int = 7) -> np.ndarray:
    """Fixed along-coast sand-supply profile, mean 1, min > 0.2.

    Periodic in v (integer wavenumbers only) so the supply has no seam
    where the coast wraps.
    """
    rng = np.random.default_rng(seed + 1000)
    v = np.arange(NV) * DU
    prof = np.ones(NV)
    for m, amp in ((2, 0.40), (3, 0.25), (5, 0.30), (7, 0.15)):
        prof += amp * np.cos(2.0 * np.pi * m * v / (NV * DU)
                             + float(rng.uniform(0.0, 2.0 * np.pi)))
    # Two broad supply bumps (wrapped Gaussians).  A flatter profile
    # was tried (bumps 0.20, Fourier amplitudes halved): the tongues
    # persisted and the loop convergence worsened (2.58 m vs 1.84 m),
    # so the peaked profile stands.
    for centre in (0.22, 0.68):
        d = np.abs(v / (NV * DU) - centre)
        d = np.minimum(d, 1.0 - d) * (NV * DU)
        prof += 0.45 * np.exp(-(d / 28.0) ** 2)
    prof /= prof.mean()
    prof = np.clip(prof, 0.2, None)
    prof /= prof.mean()
    return prof


def pulse_steps(steps_per_lap: int = STEPS_PER_LAP) -> list[int]:
    """Step indices of the 11 pulses inside a lap (same every lap)."""
    return [int(round(j * steps_per_lap / N_PULSES)) for j in range(N_PULSES)]


# --------------------------------------------------------------------------
# The five moves
# --------------------------------------------------------------------------
class DuneModel:
    def __init__(self, step_scale: float = STEP_SCALE, eat: float = EAT,
                 pulse_amp: float = PULSE_AMP,
                 steps_per_lap: int = STEPS_PER_LAP):
        self.step_scale = step_scale
        self.eat = eat
        self.pulse_amp = pulse_amp
        self.u_m = np.arange(NU)[:, None] * DU
        # Precompute the Fourier-space stress factor for the mirror-padded
        # grid (2*NU along u, NV along v).  Factor is zero at k = 0.
        # Wavenumbers are DISCRETE, in cycles per cell (see move 2 above):
        # with kx in radians per metre the stress perturbation is ~6x too
        # large and the model destroys the field.
        ku = np.fft.fftfreq(2 * NU)[:, None]
        kv = np.fft.fftfreq(NV)[None, :]
        k = np.sqrt(ku ** 2 + kv ** 2)
        with np.errstate(divide="ignore", invalid="ignore"):
            ratio = np.where(k > 0, np.abs(ku) / np.where(k == 0, 1.0, k), 0.0)
        # kx (notes) is along the wind, downwind positive; our u axis
        # points upwind, so kx = -ku and the odd B term changes sign.
        factor = ratio * (STRESS_A * np.abs(ku) - 1j * STRESS_B * ku)
        self.stress_factor = np.where(k > 0, factor, 0.0).astype(np.complex64)
        # Flux relaxation: q(u) = a*q(u+1) + (1-a)*q_s(u), a = exp(-DU/l_s)
        self.flux_a = float(np.exp(-DU / SAT_LEN))
        self.prof = pulse_profile()
        # Along-u taper for the pulse band (sin^2, zero at both ends).
        lo, hi = PULSE_BAND
        t = np.linspace(0.0, 1.0, hi - lo)
        self.pulse_taper = np.sin(np.pi * t) ** 2
        self.pulse_set = set(int(round(j * steps_per_lap / N_PULSES))
                             for j in range(N_PULSES))
        self.diag = {"max_tau": 0.0, "max_qs": 0.0, "max_dh": 0.0,
                     "max_slope_after": 0.0}

    # -- move 1 ---------------------------------------------------------
    def shelter_envelope(self, h: np.ndarray) -> np.ndarray:
        """E(u) = max over upwind u' of h(u') - 0.14*(u'-u)*DU.

        E(u) = 0.14*u*DU + max_{u'>=u} (h(u') - 0.14*u'*DU): a reverse
        cumulative maximum, no scan loop.
        """
        a = h - SHELTER_SLOPE * self.u_m
        m = np.maximum.accumulate(a[::-1], axis=0)[::-1]
        return SHELTER_SLOPE * self.u_m + m

    # -- move 2 ---------------------------------------------------------
    def wind_stress(self, env: np.ndarray) -> np.ndarray:
        """Shear stress tau on the envelope, via the mirrored FFT."""
        ext = np.concatenate([env, env[::-1]], axis=0)
        spec = np.fft.fft2(ext.astype(np.complex64))
        tau = np.fft.ifft2(spec * self.stress_factor).real
        return 1.0 + tau[:NU].astype(np.float64)

    # -- move 3 ---------------------------------------------------------
    @staticmethod
    def saturated_flux(tau: np.ndarray, sheltered: np.ndarray,
                       wet: np.ndarray) -> np.ndarray:
        qs = np.zeros_like(tau)
        ok = tau > TAU_C
        t = tau[ok]
        qs[ok] = t ** 1.5 * (1.0 - TAU_C / t) / (1.0 - TAU_C)
        qs[sheltered | wet] = 0.0
        return qs

    def relax_flux(self, qs: np.ndarray) -> np.ndarray:
        """Exact cell-by-cell relaxation toward q_s, downwind.

        Q(u) = a*Q(u+1) + (1-a)*q_s(u), with Q = 0 beyond the inland
        edge; evaluated with scipy's lfilter on the reversed axis.
        """
        a, b = self.flux_a, 1.0 - self.flux_a
        return lfilter([b], [1.0, -a], qs[::-1], axis=0)[::-1]

    # -- move 4 ---------------------------------------------------------
    @staticmethod
    def avalanche(h: np.ndarray, passes: int = 2) -> np.ndarray:
        """Relax slopes steeper than the angle of repose (Jacobi)."""
        for _ in range(passes):
            dh = np.zeros_like(h)
            # Across-coast pairs (no wrap: the sea / inland edges).
            d = h[:-1, :] - h[1:, :]
            ex = 0.25 * np.sign(d) * np.maximum(0.0, np.abs(d) - REPOSE * DU)
            dh[:-1, :] -= ex
            dh[1:, :] += ex
            # Along-coast pairs (periodic).
            d = h[:, :-1] - h[:, 1:]
            ex = 0.25 * np.sign(d) * np.maximum(0.0, np.abs(d) - REPOSE * DU)
            dh[:, :-1] -= ex
            dh[:, 1:] += ex
            d = h[:, -1] - h[:, 0]
            ex = 0.25 * np.sign(d) * np.maximum(0.0, np.abs(d) - REPOSE * DU)
            dh[:, -1] -= ex
            dh[:, 0] += ex
            h = h + dh
        return h

    # -- move 5 ---------------------------------------------------------
    def sea_erosion(self, h: np.ndarray) -> np.ndarray:
        """Eat sand near the water's edge, hardest on headlands.

        reach is a Gaussian in distance from the shoreline (the waves'
        reach, REACH_DIST) times a Gaussian in height above the water
        (REACH_HEIGHT), so a dune face standing in the water is undercut
        at its toe and the slope above slides after it.  A height-only
        Gaussian does not work here: the beach and the low inland plain
        sit at 0..2 m, so it would erode the whole field at once.
        """
        land = h > SEA_LEVEL
        has_land = land.any(axis=0)
        shore = np.where(has_land, np.argmax(land, axis=0), NU).astype(np.float64)
        dist = (np.arange(NU)[:, None] - shore[None, :]) * DU
        reach = np.exp(-((dist / REACH_DIST) ** 2)
                       - (np.maximum(h, 0.0) / REACH_HEIGHT) ** 2)
        # Stretches standing furthest out to sea are cut hardest.
        protrude = np.clip((shore.mean() - shore) / 10.0, 0.0, 1.5)
        mult = 1.0 + protrude
        excess = np.maximum(h - SEA_FLOOR, 0.0)
        return h - self.eat * reach * mult[None, :] * excess

    def shoreline(self, h: np.ndarray) -> np.ndarray:
        """First land cell (from the sea) per along-coast column."""
        land = h > SEA_LEVEL
        has_land = land.any(axis=0)
        return np.where(has_land, np.argmax(land, axis=0), NU).astype(np.float64)

    # -- sand supply ------------------------------------------------------
    def add_pulse(self, h: np.ndarray) -> np.ndarray:
        lo, hi = PULSE_BAND
        h[lo:hi, :] += (self.pulse_amp * self.pulse_taper[:, None]
                        * self.prof[None, :])
        return h

    # -- one step ---------------------------------------------------------
    def step(self, h: np.ndarray, step_in_lap: int) -> np.ndarray:
        env = self.shelter_envelope(h)
        tau = self.wind_stress(env)
        sheltered = h < env - 1e-9
        wet = h < SEA_LEVEL + 0.05
        qs = self.saturated_flux(tau, sheltered, wet)
        q = self.relax_flux(qs)
        q_up = np.empty_like(q)
        q_up[:-1, :] = q[1:, :]
        q_up[-1, :] = 0.0          # no airborne sand beyond the inland edge
        dh = self.step_scale * (q_up - q) / DU
        h = h + dh
        h = self.avalanche(h)
        h = self.sea_erosion(h)
        if step_in_lap in self.pulse_set:
            h = self.add_pulse(h)
        d = self.diag
        d["max_tau"] = max(d["max_tau"], float(tau.max()))
        d["max_qs"] = max(d["max_qs"], float(qs.max()))
        d["max_dh"] = max(d["max_dh"], float(np.abs(dh).max()))
        return h


# --------------------------------------------------------------------------
# Ridge shaping (post-process, per sampled key)
# --------------------------------------------------------------------------
def ridge_pass(h: np.ndarray, min_h: float = 4.0, max_raise: float = 1.8,
               band_cells: int = 10) -> np.ndarray:
    """Sharpen the crests of dunes above ~min_h metres.

    For each brink (a local maximum along u whose lee face drops steeply
    toward the sea) the ground inland of the brink is raised toward the
    line that carries the steep face on up at its own slope, by up to
    ``max_raise`` metres, with a smooth taper to zero at the far end of
    the band so no cliff is left.  The amount ramps in smoothly between
    4 m and 6 m of dune height, so a dune crossing the threshold does not
    pop between keys.  This is our own shaping, following the description
    in the notes ("raises the ground behind the edges of the taller dunes,
    by up to 1.8 m, and carries each steep face on up at its own slope").
    """
    out = h.copy()
    # Lee-face slope: drop toward the sea over the next few cells.
    # Brink: local max along u, steep face just seaward, tall enough.
    local_max = (h >= np.roll(h, 1, axis=0)) & (h >= np.roll(h, -1, axis=0))
    # np.roll wraps along u; fix the two edge rows (sea / inland edges
    # never hold a brink: the sea is flat and the inland edge is the
    # supply band).
    local_max[0, :] = False
    local_max[-1, :] = False
    face = np.zeros_like(h)
    for k in range(1, 7):
        face = np.maximum(face, (h - np.roll(h, k, axis=0)) / (k * DU))
    face[0:6, :] = 0.0
    brink = local_max & (face > 0.50) & (h > min_h)
    if not brink.any():
        return out
    slope = np.clip(face, 0.50, 0.75)          # the face's own slope
    ramp = smoothstep(min_h, min_h + 2.0, h)  # 0 below 4 m, 1 above 6 m
    # Taper: full raise near the brink, smooth to zero at band_cells.
    k_idx = np.arange(1, band_cells + 1)
    taper = np.where(k_idx <= 2, 1.0,
                     0.5 * (1.0 + np.cos(np.pi * (k_idx - 2)
                                         / (band_cells - 2))))
    raised = out
    for k, tp in zip(k_idx, taper):
        if tp <= 0.0:
            continue
        # A cell u is raised by a brink k cells seaward (u - k).
        h_b = np.roll(h, k, axis=0)
        m_b = np.roll(slope, k, axis=0)
        r_b = np.roll(ramp, k, axis=0)
        b_b = np.roll(brink, k, axis=0)
        # Rows that wrapped around the u edges are not real brinks.
        b_b[:k, :] = False
        line = h_b + m_b * k * DU
        want = np.where(b_b, line - h, 0.0)
        give = np.minimum(np.maximum(want, 0.0), max_raise * r_b) * tp
        raised = np.maximum(raised, h + give)
    return raised


# --------------------------------------------------------------------------
# Driver
# --------------------------------------------------------------------------
def run(laps: int = LAPS, steps_per_lap: int = STEPS_PER_LAP,
        step_scale: float = STEP_SCALE, eat: float = EAT,
        pulse_amp: float = PULSE_AMP, seed: int = 7,
        out_dir: str | None = None, verbose: bool = True):
    t_start = time.time()
    model = DuneModel(step_scale=step_scale, eat=eat, pulse_amp=pulse_amp,
                      steps_per_lap=steps_per_lap)
    key_stride = steps_per_lap // KEYS_PER_LAP
    h = initial_field(seed)
    h_prev_end = None
    keys = {}          # lap -> list of 32 sampled keys (float32)
    lap_stats = []
    for lap in range(1, laps + 1):
        t_lap = time.time()
        lap_keys = []
        for step in range(steps_per_lap):
            if lap >= laps - 1 and step % key_stride == 0:
                lap_keys.append(h.astype(np.float32))
            h = model.step(h, step)
        if lap in LEAN_LAPS and h_prev_end is not None:
            h = (1.0 - LEAN) * h + LEAN * h_prev_end
        h_prev_end = h.copy()
        if lap >= laps - 1:
            keys[lap] = np.stack(lap_keys)
        vol = float(h.sum() * DU * DU)
        shore = model.shoreline(h)
        stat = {
            "lap": lap,
            "seconds": round(time.time() - t_lap, 1),
            "max_h": round(float(h.max()), 3),
            "max_h_dunes": round(float(h[90:, :].max()), 3),
            "min_h": round(float(h.min()), 3),
            "mean_h": round(float(h.mean()), 3),
            "mean_h_dunes": round(float(h[90:, :].mean()), 3),
            "shore_u_mean": round(float(shore.mean()), 1),
            "shore_u_min": round(float(shore.min()), 1),
            "volume_m3": round(vol, 1),
            "max_tau": round(model.diag["max_tau"], 3),
            "max_qs": round(model.diag["max_qs"], 3),
            "max_dh_step": round(model.diag["max_dh"], 4),
        }
        lap_stats.append(stat)
        if verbose:
            print(f"lap {lap}/{laps}: {stat}", flush=True)
    keys_prev = keys.get(laps - 1)
    keys_last = keys.get(laps)
    total = time.time() - t_start
    if verbose:
        print(f"total model time: {total:.1f} s", flush=True)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
        if keys_prev is not None:
            np.save(os.path.join(out_dir, f"keys_lap{laps - 1}.npy"),
                    keys_prev)
        if keys_last is not None:
            np.save(os.path.join(out_dir, f"keys_lap{laps}.npy"),
                    keys_last)
        np.save(os.path.join(out_dir, "final_state.npy"),
                h.astype(np.float32))
        with open(os.path.join(out_dir, "run_stats.json"), "w") as f:
            json.dump({"laps": laps, "steps_per_lap": steps_per_lap,
                       "step_scale": step_scale, "eat": eat,
                       "pulse_amp": pulse_amp, "seed": seed,
                       "total_seconds": round(total, 1),
                       "lap_stats": lap_stats}, f, indent=2)
    return keys_prev, keys_last, h, lap_stats, total


def main() -> None:
    ap = argparse.ArgumentParser(description="Offline dune model (clean-room)")
    ap.add_argument("--laps", type=int, default=LAPS)
    ap.add_argument("--steps", type=int, default=STEPS_PER_LAP)
    ap.add_argument("--step-scale", type=float, default=STEP_SCALE)
    ap.add_argument("--eat", type=float, default=EAT)
    ap.add_argument("--pulse-amp", type=float, default=PULSE_AMP)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default="tools/coastal/.cache")
    args = ap.parse_args()
    run(laps=args.laps, steps_per_lap=args.steps,
        step_scale=args.step_scale, eat=args.eat,
        pulse_amp=args.pulse_amp, seed=args.seed, out_dir=args.out)


if __name__ == "__main__":
    main()
