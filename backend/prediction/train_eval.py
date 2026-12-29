"""Fit and test the congestion model against simple guesses.

  python -m prediction.train_eval fit  --data DIR/runs --out DIR     (train and validation runs only; freezes model and code)
  python -m prediction.train_eval test --data DIR/runs --out DIR     (test2 and live runs, once: refuses to run a second time)

What is predicted, per junction and for 2, 5 and 10 minutes ahead:
  density  worst incoming lane of the junction (veh/km), averaged over the minute around that moment
  alert    the app's congestion rule (a lane above the limit) is true at any second of that minute
The simple guesses include a weighted sum of now, the last minute and the last 5 minutes, fitted on the train runs.
The model is the average of five training seeds. Its form is picked on the validation runs.
A horizon counts as useful only if, on the fresh mixed runs (test2), the model beats the best simple guess (picked on the
validation runs) with at least 10 percent less density error, and with better average precision for the alert, both over all
moments and over the moments without a recent alert, each with a 95 percent interval over runs that stays above zero.
The same density rule is applied to the "live" runs (live demand) and reported separately. Fixed before those runs were made.
Every method, simple or not, gets its warning level chosen on the validation runs (best F1). Whole runs are split by seed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.core.threshold_config import DEFAULT_CONGESTION_THRESHOLD as LIMIT  # noqa: E402
from prediction.features import HISTORY, LENGTH_KM, build  # noqa: E402
from prediction.make_data import HORIZONS, KINDS, LIVE_KINDS  # noqa: E402

STEP, WARMUP, HALF = 10, 600, 30                     # one prediction every 10 s; the first 10 minutes fill an empty road
QUIET = 180                                          # an alert is "new" after 3 minutes without one
SIMPLE = ("stays as now", "average of last minute", "average of 5 minutes", "straight line trend", "corrected average", "weighted sum")
SEEDS = 5
LOADS = ((0, 80), (80, 200), (200, 10**6))             # vehicles on the road or waiting; Add cars stops at 200
# Which inputs each model may read. "all readings" is a candidate for "full"; the others show where the skill comes from.
MODELS = {"all readings": None, "no neighbours": ("own now", "own history", "lights"), "own road now only": ("own now", "lights"),
          "no history": ("own now", "lights", "now neighbours")}


def load(folder, split):
    runs = []
    for path in sorted(Path(folder).glob(f"{split}_*.npz")):
        run = dict(np.load(path))
        run["name"], run["kind"] = path.stem, str(run["kind"])
        worst = (run["count"] / LENGTH_KM).reshape(-1, 4, 4).max(2)
        t = np.arange(WARMUP, len(worst) - max(HORIZONS) - HALF, STEP)
        run["worst"], run["t"] = worst, t
        run["x"], run["groups"] = build(run, t)
        run["y"] = np.stack([[worst[s + h - HALF:s + h + HALF].mean(0) for h in HORIZONS] for s in t]).transpose(0, 2, 1)
        run["e"] = np.stack([[(worst[s + h - HALF:s + h + HALF] > LIMIT).any(0) for h in HORIZONS] for s in t]).transpose(0, 2, 1)
        run["quiet"] = np.stack([~(worst[s - QUIET + 1:s + 1] > LIMIT).any(0) for s in t])
        real = worst > LIMIT
        run["cum"] = np.vstack([np.zeros((1, 4), int), np.cumsum(real, 0)])
        run["onsets"] = [np.array([o for o in np.flatnonzero(real[:, j]) if o >= QUIET and not real[o - QUIET:o, j].any()], int) for j in range(4)]
        secs = np.arange(HISTORY) - HISTORY + 1.0
        past = np.stack([worst[s - HISTORY + 1:s + 1] for s in t])
        slope = np.tensordot(secs - secs.mean(), past, (0, 1)) / ((secs - secs.mean()) ** 2).sum()
        same = lambda v: np.repeat(v[..., None], 3, 2)
        trend = past.mean(1)[..., None] + slope[..., None] * (np.array(HORIZONS) - secs.mean())
        run["simple"] = {"stays as now": same(worst[t]), "average of last minute": same(past[:, -60:].mean(1)),
                         "average of 5 minutes": same(past.mean(1)), "straight line trend": np.clip(trend, 0, 200)}
        runs.append(run)
    if not runs:
        raise SystemExit(f"no {split} runs in {folder}")
    return runs


def cat(runs, key):
    return np.concatenate([r[key] for r in runs])


class Net(nn.Module):
    """Two small layers shared by the four junctions; gives density and alert chance for the three horizons."""
    def __init__(self, n, hidden=64):
        super().__init__()
        self.body = nn.Sequential(nn.Linear(n, hidden), nn.ReLU(), nn.Dropout(0.2), nn.Linear(hidden, hidden), nn.ReLU()) if hidden else nn.Identity()
        self.head = nn.Linear(hidden or n, 6)

    def forward(self, x):
        o = self.head(self.body(x))
        return o[..., :3] * 40.0, o[..., 3:]


def columns(groups, names, allowed):
    if allowed is None:
        return np.arange(len(groups))
    return np.array([i for i, g in enumerate(groups) if g in allowed])


def now_groups(groups):
    """Inputs of the neighbours that describe this moment only (first of the four time windows of each reading)."""
    g, seen = list(groups), 0
    first = groups.index("neighbours")
    for lane in range(2):
        for q in range(3):
            g[first + lane * 14 + q * 4] = "now neighbours"
    for i in range(first + 28, len(g)):
        if g[i] == "neighbours":
            g[i] = "now neighbours"
    return g


def weighted_inputs(run):
    """Now, last minute, last 5 minutes and one constant per junction: [moments, 4, 7]."""
    v = [run["simple"][n][..., 0] for n in ("stays as now", "average of last minute", "average of 5 minutes")]
    return np.concatenate([np.stack(v, -1), np.broadcast_to(np.eye(4), v[0].shape + (4,))], -1)


def fit_weighted(runs):
    """Weights with the smallest average absolute error, the same aim as the model: [7, 3 horizons]."""
    x, y = cat([{"w": weighted_inputs(r)} for r in runs], "w").reshape(-1, 7), cat(runs, "y").reshape(-1, 3)
    out = []
    for k in range(3):
        w = np.ones(len(x))
        for _ in range(50):
            q = np.sqrt(w)
            c = np.linalg.lstsq(x * q[:, None], y[:, k] * q, rcond=None)[0]
            w = 1 / np.maximum(np.abs(y[:, k] - x @ c), 0.1)
        out.append(c)
    return np.stack(out, 1)


def fit_net(train, val, cols, hidden, seed=0, base=None):
    """``base``: weights of the weighted sum if the network only learns a correction to it."""
    torch.manual_seed(seed); np.random.seed(seed)
    arr = lambda rs, k: torch.as_tensor(cat(rs, k).reshape(-1, cat(rs, k).shape[-1]).astype(np.float32))
    add = lambda rs: 0.0 if base is None else torch.as_tensor(np.concatenate([weighted_inputs(r) @ base for r in rs]).reshape(-1, 3).astype(np.float32))
    B, Bv = add(train), add(val)
    X, Y, E = arr(train, "x")[:, cols], arr(train, "y") - B, arr(train, "e")
    Xv, Yv, Ev = arr(val, "x")[:, cols], arr(val, "y") - Bv, arr(val, "e")
    mu, sd = X.mean(0), X.std(0).clamp_min(1e-3)
    X, Xv = ((X - mu) / sd).clamp(-6, 6), ((Xv - mu) / sd).clamp(-6, 6)
    net = Net(X.shape[1], hidden)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=1e-2)
    # absolute error matches the reported measure; the alert part is ordinary log loss
    loss = lambda n, x, y, e: (n(x)[0] - y).abs().mean() / 10 + nn.functional.binary_cross_entropy_with_logits(n(x)[1], e)
    best, state, bad = 1e9, None, 0
    for epoch in range(40):
        net.train()
        for b in torch.randperm(len(X)).split(1024):
            opt.zero_grad()
            d, a = net(X[b])
            l = (d - Y[b]).abs().mean() / 10 + nn.functional.binary_cross_entropy_with_logits(a, E[b])
            l.backward(); opt.step()
        net.eval()
        with torch.no_grad():
            v = float(loss(net, Xv, Yv, Ev))
        if v < best - 1e-4:
            best, bad, state = v, 0, {k: t.clone() for k, t in net.state_dict().items()}
        else:
            bad += 1
            if bad == 6:
                break
    return dict(state=state, mu=mu, sd=sd, cols=torch.as_tensor(cols), hidden=hidden, base=base, val_loss=best)


def predict(members, run):
    """Average over the training seeds."""
    d, a = zip(*(predict_one(m, run) for m in members))
    return np.mean(d, 0), np.mean(a, 0)


def predict_one(m, run):
    x = run["x"]
    net = Net(len(m["cols"]), m["hidden"]); net.load_state_dict(m["state"]); net.eval()
    with torch.no_grad():
        d, a = net(((torch.as_tensor(x)[..., m["cols"]] - m["mu"]) / m["sd"]).clamp(-6, 6))
    d = d.numpy() + (0.0 if m["base"] is None else weighted_inputs(run) @ m["base"])
    return d.clip(0), torch.sigmoid(a).numpy()


def best_level(score, truth):
    """Warning level with the best F1."""
    levels = np.unique(np.quantile(score, np.linspace(0.01, 0.995, 200)))
    f1 = [2 * ((score >= l) & truth).sum() / max((score >= l).sum() + truth.sum(), 1) for l in levels]
    return float(levels[int(np.argmax(f1))])


def average_precision(score, truth):
    if not truth.any():
        return float("nan")
    hit = truth[np.argsort(-score, kind="stable")]
    return float((np.cumsum(hit) / np.arange(1, len(hit) + 1))[hit].mean())


def forecasts(runs, fitted):
    """name -> list over runs of (density forecast, warning score)."""
    out = {n: [(r["simple"][n], r["simple"][n]) for r in runs] for n in SIMPLE[:4]}
    a, b = fitted["corrected"]
    out["corrected average"] = [(a + b * r["simple"]["average of 5 minutes"],) * 2 for r in runs]
    out["weighted sum"] = [((weighted_inputs(r) @ fitted["weighted"]).clip(0),) * 2 for r in runs]
    for n, m in fitted["models"].items():
        out[n] = [predict(m, r) for r in runs]
    return out


def warnings(run, score, level, k):
    """False alarms, all alarms, and for each new real alert the warning time in seconds (nan: none, or under a minute).

    An alarm raised at second s covers s to s + horizon + 30 s; if the method still warns after that, a new alarm is raised.
    So a warning that never goes away is not counted as a single alarm. An alarm is false if no real alert comes in its time.
    """
    span, t = HORIZONS[k] + HALF, run["t"]
    false, total, lead = 0, 0, []
    for j in range(4):
        cum, new = run["cum"][:, j], run["onsets"][j]
        on, last, raised = t[score[:, j, k] >= level], -10**9, []
        for s in on:
            if s > last + span:
                raised.append(s); last = s
        raised = np.array(raised, int)
        total += len(raised)
        if len(raised):
            false += int((cum[raised + span + 1] == cum[raised + 1]).sum())
        for o in new[(new >= t[0] + span) & (new <= t[-1])]:
            a = np.searchsorted(on, o - span)
            lead.append(o - on[a] if a < len(on) and on[a] <= o - 60 else np.nan)
    return false, total, lead


def equal_alarm_level(runs, scores, k, allowed=2.0):
    """Lowest warning level that keeps false alarms at or under ``allowed`` per hour for the four junctions together."""
    hours = sum(len(r["t"]) for r in runs) * STEP / 3600
    best, seen = np.inf, -1.0
    for level in np.unique(np.quantile(np.concatenate([p[..., k].ravel() for p in scores]), np.linspace(0.02, 0.999, 150))):
        res = [warnings(r, p, level, k) for r, p in zip(runs, scores)]
        warned = np.isfinite(np.concatenate([l for *_, l in res])).mean()
        if sum(f for f, *_ in res) / hours <= allowed and warned > seen:
            best, seen = float(level), warned
    return best


def measure(runs, fc, levels, equal, k):
    """All reported numbers of one method and horizon over a set of runs."""
    err = np.array([np.abs(d[..., k] - r["y"][..., k]).mean() for r, (d, _) in zip(runs, fc)])
    s, e, q = (np.concatenate([a.ravel() for a in v]) for v in
               ([p[..., k] for _, p in fc], [r["e"][..., k] for r in runs], [r["quiet"] for r in runs]))
    w = s >= levels[k]
    pr = lambda m: (float((w & e & m).sum() / max((w & m).sum(), 1)), float((w & e & m).sum() / max((e & m).sum(), 1)))
    per_run = [warnings(r, p, levels[k], k) for r, (_, p) in zip(runs, fc)]
    hours = np.array([len(r["t"]) * STEP / 3600 for r in runs])
    same = [warnings(r, p, equal[k], k) for r, (_, p) in zip(runs, fc)]
    lead = np.concatenate([l for *_, l in same])
    fa2 = np.array([f for f, *_ in same]) / hours
    fa = np.array([f for f, *_ in per_run]) / hours
    ok = np.ones(len(s), bool)
    # Lasting congestion: the minute as a whole is above the limit (a normal red light can trip the app's alert for some seconds).
    d, y = np.concatenate([f[0][..., k].ravel() for f in fc]), np.concatenate([r["y"][..., k].ravel() for r in runs])
    calm = np.concatenate([r["simple"]["average of last minute"][..., 0].ravel() for r in runs]) <= LIMIT
    hit = lambda m: (d > LIMIT) & (y > LIMIT) & m
    lasting = {f"lasting_{n}precision": float(hit(m).sum() / max(((d > LIMIT) & m).sum(), 1)) for n, m in (("", ok), ("new_", calm))}
    lasting |= {f"lasting_{n}recall": float(hit(m).sum() / max(((y > LIMIT) & m).sum(), 1)) for n, m in (("", ok), ("new_", calm))}
    lasting["lasting_new_base_rate"] = float((y > LIMIT)[calm].mean())
    return dict(**lasting, error=float(err.mean()), error_sd=float(err.std(ddof=1)), error_runs=err.tolist(),
                precision=pr(ok)[0], recall=pr(ok)[1], average_precision=average_precision(s, e),
                new_precision=pr(q)[0], new_recall=pr(q)[1], new_average_precision=average_precision(s[q], e[q]), new_base_rate=float(e[q].mean()),
                false_alarms_per_hour=float(fa.mean()), false_alarms_sd=float(fa.std(ddof=1)),
                false_minutes_per_hour=float((w & ~e).sum() / 4 * STEP / 60 / hours.sum()), base_rate=float(e.mean()),
                new_alerts=int(len(lead)), equal_false_alarms=float(fa2.mean()), equal_false_alarms_sd=float(fa2.std(ddof=1)), warned=float(np.isfinite(lead).mean()) if len(lead) else None,
                median_warning_s=float(np.nanmedian(lead)) if np.isfinite(lead).any() else None)


def report(runs, fitted, kinds=KINDS):
    fc = forecasts(runs, fitted)
    out = {}
    for group in ("all",) + kinds:
        idx = [i for i, r in enumerate(runs) if group in ("all", r["kind"])]
        rs = [runs[i] for i in idx]
        out[group] = {n: {str(h // 60): measure(rs, [f[i] for i in idx], fitted["levels"][n], fitted["equal"][n], k) for k, h in enumerate(HORIZONS)}
                      for n, f in fc.items()}
    return out


def show(rep, groups=("all",) + KINDS):
    for g in groups:
        print(f"\n[{g}]  error (sd) | precision recall AP | new only: precision recall AP (base) | false alarms/h | at equal false alarms: alarms/h, new alerts, share warned, median warning s")
        for h in HORIZONS:
            for n, r in rep[g].items():
                m = r[str(h // 60)]
                print(f"{h // 60:>2} min {n:24s} {m['error']:5.2f} ({m['error_sd']:.2f}) | {m['precision']:.2f} {m['recall']:.2f} {m['average_precision']:.2f} | "
                      f"{m['new_precision']:.2f} {m['new_recall']:.2f} {m['new_average_precision']:.2f} ({m['new_base_rate']:.2f}) | {m['false_alarms_per_hour']:4.1f} | "
                      f"{m['equal_false_alarms']:.1f} {m['new_alerts']} {m['warned'] if m['warned'] is None else round(m['warned'], 2)} {m['median_warning_s']} | "
                      f"lasting {m['lasting_precision']:.2f} {m['lasting_recall']:.2f} new {m['lasting_new_precision']:.2f} {m['lasting_new_recall']:.2f} ({m['lasting_new_base_rate']:.2f})")


def straight_fit(x, y):
    """y = a + b x with the smallest average absolute error, the same aim as the model."""
    w = np.ones(len(x))
    for _ in range(50):
        b, c = np.polyfit(x, y, 1, w=np.sqrt(w))
        w = 1 / np.maximum(np.abs(y - b * x - c), 0.1)
    return c, b


def compare(runs, fitted, draws=500):
    """Model minus the best simple guess, resampling whole runs."""
    fc, rng, out = forecasts(runs, fitted), np.random.default_rng(0), {}
    picks = [rng.integers(0, len(runs), len(runs)) for _ in range(draws)]
    interval = lambda v: [float(x) for x in np.percentile(v, [2.5, 97.5])]
    for k, h in enumerate(HORIZONS):
        simple = fitted["best_simple"][k]
        err = {n: np.array([np.abs(d[..., k] - r["y"][..., k]).mean() for r, (d, _) in zip(runs, fc[n])]) for n in ("full", simple["error"])}
        cut = 1 - err["full"].mean() / err[simple["error"]].mean()
        row = {"simple_error": simple["error"], "error_cut": float(cut),
               "error_cut_interval": interval([1 - err["full"][p].mean() / err[simple["error"]][p].mean() for p in picks])}
        for part in ("all", "new"):
            n = simple["ap_" + part]
            keep = [np.ones_like(r["quiet"]) if part == "all" else r["quiet"] for r in runs]
            data = [(f[1][..., k][m], g[1][..., k][m], r["e"][..., k][m]) for f, g, r, m in zip(fc["full"], fc[n], runs, keep)]
            def gain(p):
                a, b, e = (np.concatenate([data[i][q] for i in p]) for q in range(3))
                return average_precision(a, e) - average_precision(b, e)
            row["simple_ap_" + part], row["ap_gain_" + part] = n, gain(range(len(runs)))
            row["ap_gain_" + part + "_interval"] = interval([gain(p) for p in picks[:200]])
        row["useful"] = bool(row["error_cut"] >= 0.1 and all(row[q + "_interval"][0] > 0 for q in ("error_cut", "ap_gain_all", "ap_gain_new")))
        out[str(h // 60)] = row
    return out


def context(runs, fitted):
    """Facts needed to read the result: cars already on the road, presses that nobody can foresee, and light traffic."""
    fc, out = forecasts(runs, fitted), {"cars_already_on_road": {}, "sudden_error": {}}
    for k, h in enumerate(HORIZONS):
        out["cars_already_on_road"][str(h // 60)] = float(sum(r["already"][r["t"] + h, :, k].sum() for r in runs) / sum(r["count"][r["t"] + h].sum() for r in runs))
        simple, parts = fitted["best_simple"][k]["error"], {}
        for label in ("cars added in between", "no cars added in between"):
            v = {"full": [], simple: []}
            for i, r in enumerate(runs):
                if not r["kind"].endswith("sudden"):
                    continue
                total = np.concatenate([[0], np.cumsum(r["added"])])
                m = (total[r["t"] + h + HALF] > total[r["t"] + 1]) == label.startswith("cars")
                for n in v:
                    v[n].append(np.abs(fc[n][i][0][m][..., k] - r["y"][m][..., k]).ravel())
            parts[label] = {("model" if n == "full" else n): float(np.concatenate(x).mean()) if x else None for n, x in v.items()}
        out["sudden_error"][str(h // 60)] = parts
    light = [i for i, r in enumerate(runs) if r["kind"].endswith("steady") and r["scale"][0] < 1.2]
    out["light_steady"] = {"runs": len(light), "alert_time_share": float(np.mean([(runs[i]["worst"][WARMUP:] > LIMIT).mean() for i in light]))}
    lengths = []
    for r in runs:
        for j in range(4):
            edge = np.flatnonzero(np.diff(np.concatenate([[0], (r["worst"][WARMUP:, j] > LIMIT).astype(int), [0]])))
            lengths += list(edge[1::2] - edge[::2])
    out["median_alert_length_s"] = float(np.median(lengths))
    return out


def by_load(runs, fitted, draws=1000):
    """Density error by vehicles in the system at the moment of predicting, and the cut against the weighted sum."""
    fc, rng, out = forecasts(runs, fitted), np.random.default_rng(0), {}
    picks = rng.integers(0, len(runs), (draws, len(runs)))
    for lo, hi in LOADS + ((0, 200),):
        masks = [(r["load"][r["t"]] >= lo) & (r["load"][r["t"]] < hi) for r in runs]
        rows = {"moments": int(sum(m.sum() for m in masks) * 4)}
        for k, h in enumerate(HORIZONS):
            tot = {n: np.array([np.abs(f[0][m][..., k] - r["y"][m][..., k]).sum() for f, r, m in zip(fc[n], runs, masks)]) for n in SIMPLE + ("full",)}
            cut = 1 - tot["full"][picks].sum(1) / np.maximum(tot["weighted sum"][picks].sum(1), 1e-9)
            rows[str(h // 60)] = {**{n: float(v.sum() / max(rows["moments"], 1)) for n, v in tot.items()},
                                  "alert_share": float(sum(r["e"][m][..., k].sum() for r, m in zip(runs, masks)) / max(rows["moments"], 1)),
                                  "cut_vs_weighted": float(1 - tot["full"].sum() / max(tot["weighted sum"].sum(), 1e-9)),
                                  "interval": [float(v) for v in np.percentile(cut, [2.5, 97.5])]}
        out[f"{lo} to {hi}"] = rows
    return out


def by_seed(runs, fitted):
    """Error of each training seed on its own: how much one lucky or unlucky seed matters."""
    return {str(h // 60): [float(np.mean([np.abs(predict_one(m, r)[0][..., k] - r["y"][..., k]).mean() for r in runs])) for m in fitted["models"]["full"]]
            for k, h in enumerate(HORIZONS)}


def code_hash(out):
    here = Path(__file__).resolve().parent
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (here / "features.py", here / "make_data.py", here / "train_eval.py", Path(out) / "model.pt")}


def fit(a):
    train, val = load(a.data, "train"), load(a.data, "val")
    print(len(train), "train runs,", len(val), "validation runs,", train[0]["x"].shape[-1], "inputs")
    groups = now_groups(train[0]["groups"])
    allowed = lambda n: MODELS[n]
    base = np.concatenate([r["simple"]["average of 5 minutes"][..., 0].ravel() for r in train])
    co = [straight_fit(base, cat(train, "y")[..., k].ravel()) for k in range(3)]
    fitted = {"corrected": (np.array([c[0] for c in co]), np.array([c[1] for c in co])), "models": {}}
    fitted["weighted"] = fit_weighted(train)
    print("weighted sum (now, last minute, 5 minutes, one constant per junction):", fitted["weighted"].round(2).tolist())
    everything = columns(groups, None, None)
    tries = {(h, c): [fit_net(train, val, everything, h, s, fitted["weighted"] if c else None) for s in range(SEEDS)]
             for h, c in ((0, False), (64, False), (64, True))}
    loss = {}
    for key, ms in tries.items():
        # judged on the average of the seeds, as it is used; same loss as in training
        d, p = (np.concatenate(v) for v in zip(*(predict(ms, r) for r in val)))
        e, p = cat(val, "e"), p.clip(1e-6, 1 - 1e-6)
        mae = np.abs(d - cat(val, "y")).mean((0, 1))
        loss[key] = float(mae.mean() / 10 - np.where(e, np.log(p), np.log(1 - p)).mean())
        print(f"hidden {key[0]}, {'correction to the weighted sum' if key[1] else 'plain'}: validation loss {loss[key]:.4f}, error {mae.round(2)}", flush=True)
    best = min(loss, key=loss.get)
    print("picked", best)
    fitted["models"]["full"] = tries[best]
    for n in MODELS:
        fitted["models"][n] = tries[64, False] if MODELS[n] is None else [fit_net(train, val, columns(groups, None, allowed(n)), 64, s) for s in range(SEEDS)]
    ev = cat(val, "e")
    fitted["levels"] = {n: [best_level(np.concatenate([s[..., k].ravel() for _, s in f]), ev[..., k].ravel()) for k in range(3)]
                        for n, f in forecasts(val, fitted).items()}
    fitted["equal"] = {n: [equal_alarm_level(val, [s for _, s in f], k) for k in range(3)] for n, f in forecasts(val, fitted).items()}
    fitted["limit"], fitted["horizons"], fitted["hidden"] = LIMIT, HORIZONS, best
    rep = report(val, fitted)
    pick = lambda h, key, sign: max(SIMPLE, key=lambda n: sign * rep["all"][n][str(h // 60)][key])
    fitted["best_simple"] = [{"error": pick(h, "error", -1), "ap_all": pick(h, "average_precision", 1), "ap_new": pick(h, "new_average_precision", 1)}
                             for h in HORIZONS]
    torch.save(fitted, Path(a.out) / "model.pt")
    extra = {"compare": compare(val, fitted), "context": context(val, fitted), "by_load": by_load(val, fitted), "by_seed": by_seed(val, fitted)}
    json.dump({"results": rep, **extra}, open(Path(a.out) / "validation.json", "w"))
    show(rep, ("all",)); print(json.dumps(extra, indent=1))
    json.dump({"time": time.strftime("%F %T"), "sha256": code_hash(a.out)}, open(Path(a.out) / "frozen.json", "w"), indent=1)


def test(a):
    path = Path(a.out) / "test.json"
    if path.exists():
        raise SystemExit("The test runs were already used. Results: " + str(path))
    if json.load(open(Path(a.out) / "frozen.json"))["sha256"] != code_hash(a.out):
        raise SystemExit("Model or code changed after the freeze.")
    fitted = torch.load(Path(a.out) / "model.pt", weights_only=False)
    result = {}
    for split, kinds in (("test2", KINDS), ("live", LIVE_KINDS)):
        runs = load(a.data, split)
        print(f"\n===== {split}: {len(runs)} runs")
        rep = report(runs, fitted, kinds)
        extra = {"compare": compare(runs, fitted), "context": context(runs, fitted), "by_load": by_load(runs, fitted), "by_seed": by_seed(runs, fitted)}
        result[split] = {"runs": [r["name"] for r in runs], "results": rep, **extra}
        show(rep, ("all",) + kinds); print(json.dumps(extra, indent=1))
    json.dump(result, open(path, "w"))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("stage", choices=("fit", "test"))
    p.add_argument("--data", required=True)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    torch.set_num_threads(1)
    {"fit": fit, "test": test}[a.stage](a)
