"""Inputs of the congestion model: only what the live server knows at that second (last 5 minutes of its own readings).

All inputs come from arrays the live loop can keep in memory, one row per second, lanes in the order of ``make_data.LANES``:
count, halt (standing cars), speed (m/s), entered (cars seen on the lane for the first time), phase (one per junction).
Per junction the lanes are: road from outside east/west, road from outside north/south, road from the neighbour east/west,
road from the neighbour north/south. ``FEEDER`` gives the outside road of the neighbour that sends cars into the last two.
"""
from __future__ import annotations

import numpy as np

from app.services.density_calculator import DensityCalculator
from prediction.make_data import JUNCTIONS, LANES

HISTORY = 300                                                             # seconds
LENGTH_KM = np.array([DensityCalculator.LANE_LENGTHS[l] for l in LANES])
FEEDER = {"lane_AB_west": "lane_B_east_in", "lane_AD_north": "lane_D_south_in",
          "lane_AB_east": "lane_A_west_in", "lane_BC_north": "lane_C_south_in",
          "lane_CD_east": "lane_D_west_in", "lane_BC_south": "lane_B_north_in",
          "lane_CD_west": "lane_C_east_in", "lane_AD_south": "lane_A_north_in"}
WINDOWS = ((0, 10), (10, 60), (60, 120), (120, 300))                      # seconds back from now
FREE_SPEED = 10.0


def _running(x):
    return np.vstack([np.zeros((1, x.shape[1])), np.cumsum(x, 0)])


def build(run, times):
    """Inputs [len(times), 4 junctions, F] and the group of each input ("own now", "own history", "neighbours", "lights")."""
    times = np.asarray(times)
    density = run["count"] / LENGTH_KM
    halting = run["halt"] / LENGTH_KM
    speed = np.where(run["count"] > 0, run["speed"], FREE_SPEED)          # an empty lane counts as free flow
    c = {"density": _running(density), "halting": _running(halting), "speed": _running(speed), "entered": _running(run["entered"])}
    worst = density.reshape(len(density), 4, 4).max(2)
    cw = _running(worst)
    scale = {"density": 40.0, "halting": 40.0, "speed": 10.0}
    mean = lambda k, a, b: (c[k][times + 1 - a] - c[k][times + 1 - b]) / (b - a)
    phase = run["phase"]
    since = np.zeros(phase.shape)                                         # seconds since the light last changed
    for i in range(1, len(phase)):
        since[i] = np.where(phase[i] == phase[i - 1], since[i - 1] + 1, 0)
    out, groups = [], None
    for j in range(4):
        own = [4 * j + k for k in range(4)]
        feed = [LANES.index(FEEDER[LANES[k]]) for k in own[2:]]
        f, g = [], []

        def add(x, group):
            f.append(np.asarray(x, np.float32)); g.append(group)

        for name, lanes in (("own", own), ("neighbours", feed)):
            for k in lanes:
                for q in ("density", "halting", "speed"):
                    for w, (a, b) in enumerate(WINDOWS):
                        add(mean(q, a, b)[:, k] / scale[q], name if name == "neighbours" else ("own now" if w == 0 else "own history"))
                group = name if name == "neighbours" else "own history"
                for a, b in ((0, 60), (0, 300)):
                    add(mean("entered", a, b)[:, k] * 10.0, group)
        add(worst[times, j] / 40.0, "own now")
        for a, b in ((0, 60), (0, 120), (0, 300)):
            add((cw[times + 1 - a] - cw[times + 1 - b])[:, j] / (b - a) / 40.0, "own history")
        add(np.array([worst[t - 119:t + 1, j].max() for t in times]) / 40.0, "own history")
        add(density[times].sum(1) / 640.0, "neighbours")
        for q in {j, *(k // 4 for k in feed)}:
            group = "lights" if q == j else "neighbours"
            for p in range(4):
                add(phase[times, q] == p, group)
            add(np.minimum(since[times, q], 60) / 60.0, group)
        for q in range(4):
            add(np.full(len(times), q == j), "own now")
        out.append(np.stack(f, 1))
        groups = groups or g
    return np.stack(out, 1), groups
