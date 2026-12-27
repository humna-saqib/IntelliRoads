# Continued learning (offline retraining)

The model does not learn while the app runs. It improves in rounds, in the simulator.

| Step | Command (from `backend/`) | What it does |
|---|---|---|
| Train | `python retrain.py train --run-id r1` | Continues from the live model on normal, 1.5x and 2x traffic |
| Test | `python retrain.py test --run-id r1` | Compares the copy with the live model on new traffic |
| Approve | `python retrain.py approve --run-id r1 --by "Name"` | Makes a passed copy live at the next app start |
| Undo | `python retrain.py undo` | Goes back to the model before |

A copy passes only if it is not clearly worse at any traffic level, waiting at
normal traffic rises by 0.5 s or less, no more trips are left unfinished, and it is
clearly better at one level or more.

If the DDQN model cannot be loaded, the rule-based system controls the lights.

Each copy can be tested once. To try again, train with a new `--run-id` and `--seed`.
Approval needs at least 10 test runs per traffic level. If `active_model.json` is
damaged, `python retrain.py undo` sets it aside and the original model is used.

Limits: retraining needs Linux or macOS. Simulator only, one road network. The published evaluation figures describe
the original model. A newly approved model needs its own evaluation.
