"""One picture of the test result: a typical run on the left; on the right the error on mixed runs and at live demand.

  python -m prediction.picture --data DIR/runs --out DIR --minutes 2
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch

from prediction.make_data import HORIZONS
from prediction.train_eval import LIMIT, load, predict

NAVY, GOLD, GREY, LIGHT = "#13233F", "#B08A4E", "#8A93A3", "#C9CED8"


def typical(runs, fitted, k):
    """The run and junction with the middle error, among those where the limit is crossed for 10 to 90 percent of the time."""
    cases = []
    for r in runs:
        d = predict(fitted["models"]["full"], r)[0][..., k]
        for j in range(4):
            over = (r["y"][:, j, k] > LIMIT).mean()
            if 0.1 <= over <= 0.9:
                cases.append((float(np.abs(d[:, j] - r["y"][:, j, k]).mean()), r["name"], j, r, d[:, j]))
    cases.sort(key=lambda c: c[:3])
    print(len(cases), "cases; middle one:", cases[len(cases) // 2][:3], "range", cases[0][0], cases[-1][0])
    return cases[len(cases) // 2]


def draw(a):
    fitted = torch.load(Path(a.out) / "model.pt", weights_only=False)
    res = json.load(open(Path(a.out) / "test.json"))
    k = HORIZONS.index(a.minutes * 60)
    _, name, j, r, pred = typical(load(a.data, "test2"), fitted, k)
    plt.rcParams.update({"font.family": "Inter", "font.size": 11, "text.color": NAVY, "axes.labelcolor": NAVY, "xtick.color": NAVY,
                         "ytick.color": NAVY, "axes.edgecolor": LIGHT, "axes.spines.top": False, "axes.spines.right": False})
    fig = plt.figure(figsize=(14, 7.6), dpi=150)
    grid = fig.add_gridspec(2, 2, width_ratios=[1.35, 1], wspace=0.15, hspace=0.42, left=0.055, right=0.985, top=0.765, bottom=0.08)
    l, q, z = fig.add_subplot(grid[:, 0]), fig.add_subplot(grid[0, 1]), fig.add_subplot(grid[1, 1])
    fig.text(0.055, 0.945, a.title, fontsize=18, fontweight="semibold")
    fig.text(0.055, 0.9, a.subtitle, fontsize=11.5, color="#4A566B")
    x = (r["t"] + HORIZONS[k]) / 60
    l.plot(x, r["y"][:, j, k], color=NAVY, lw=2, label="Real density")
    l.plot(x, pred, color=GOLD, lw=2, label=f"Predicted {a.minutes} minutes earlier")
    l.axhline(LIMIT, color=GREY, lw=1.2, ls=(0, (4, 3)))
    l.text(0.83, LIMIT + 0.3, "Limit 40", transform=l.get_yaxis_transform(), va="bottom", ha="center", fontsize=10, color="#5B6577")
    l.set(xlabel="Minutes since the start of the run", ylabel="Vehicles per km, busiest lane", xlim=(x[0], x[-1]), ylim=(0, None))
    kinds = {"steady": "steady traffic", "changing": "changing demand", "sudden": "sudden extra cars"}
    l.set_title(f"A typical test run: junction {'ABCD'[j]}, {kinds[r['kind']]}", loc="left", fontsize=13, fontweight="semibold", pad=46)
    l.legend(loc="lower left", bbox_to_anchor=(-0.01, 1.0), ncol=2, frameon=False, handlelength=1.6)
    rows = [("full", "Model", GOLD), ("weighted sum", "Simple formula", NAVY), ("average of 5 minutes", "Average of last 5 minutes", GREY),
            ("stays as now", "Stays as now", LIGHT)]
    top = 1.18 * max(res["test2"]["results"]["all"][n][str(h // 60)]["error"] for n, *_ in rows for h in HORIZONS)
    for ax, split, group, what in ((q, "test2", "all", "light to heavy traffic"), (z, "live", "live_steady", "live demand, no cars added")):
        for i, (n, label, c) in enumerate(rows):
            v = [res[split]["results"][group][n][str(h // 60)]["error"] for h in HORIZONS]
            pos = np.arange(3) + (i - 1.5) * 0.2
            ax.bar(pos, v, 0.18, color=c, label=label)
            for p, y in zip(pos, v):
                ax.text(p, y + 0.25, f"{y:.1f}", ha="center", fontsize=9.5, fontweight="semibold" if n == "full" else "normal")
        ax.set_xticks(range(3), [f"{h // 60} minutes ahead" for h in HORIZONS]); ax.tick_params(axis="x", length=0)
        ax.set(ylabel="Average error, veh/km", ylim=(0, top))
        ax.set_title(f"Error, {len(res[split]['results'][group]['full']['2']['error_runs'])} fresh runs, {what}", loc="left", fontsize=13, fontweight="semibold", pad=46 if ax is q else 10)
    q.legend(loc="lower left", bbox_to_anchor=(-0.01, 1.0), ncol=4, frameon=False, handlelength=1.0, columnspacing=1.1, handletextpad=0.5, fontsize=9.5)
    for ax in (l, q, z):
        ax.grid(axis="y", color="#EEF0F4"); ax.set_axisbelow(True)
    fig.savefig(Path(a.out) / "result.png", facecolor="white")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--data", required=True); p.add_argument("--out", required=True)
    p.add_argument("--minutes", type=int, default=2)
    p.add_argument("--title", default="Congestion prediction against simple guesses")
    p.add_argument("--subtitle", default="")
    draw(p.parse_args())
