"""Delete old live readings so the database does not fill the disk."""

import os
import sqlite3
import time
from pathlib import Path

DB = Path(os.getenv("INTELLIROADS_DATA_DIR", "data")) / "intelliroads.db"
KEEP_HOURS = float(os.getenv("KEEP_HOURS", "48"))
# Only readings that the app writes every second or for each event. Other tables are kept.
TABLES = (
    "vehicle_counts", "density_readings", "occupancy_readings", "signal_decisions",
    "performance_metrics", "rl_experiences", "congestion_events", "emergency_events",
    "emergency_priority_events",
)


def prune() -> int:
    cutoff = time.time() - KEEP_HOURS * 3600
    removed = 0
    connection = sqlite3.connect(DB, timeout=30)
    try:
        for table in TABLES:
            with connection:
                removed += connection.execute(f"DELETE FROM {table} WHERE timestamp < ?", (cutoff,)).rowcount
    finally:
        connection.close()
    return removed


if __name__ == "__main__":
    while True:
        time.sleep(600)
        try:
            print(f"prune: removed {prune()} old rows", flush=True)
        except sqlite3.Error as error:
            print(f"prune: skipped ({error})", flush=True)
