"""Junction load numbers on the Reports page come from stored readings."""

from __future__ import annotations

import time

from app.core.database import Database
from app.services.db_logger import DBLogger


async def _insert(db, rows):
    await db.connection.executemany(
        "INSERT INTO density_readings (sim_time, lane_id, vehicle_count, density, level, "
        "queue_length, avg_waiting_time, timestamp) VALUES (0, ?, ?, ?, 'LOW', ?, ?, ?)",
        rows,
    )
    await db.connection.commit()


async def test_junction_load_is_computed_from_readings(tmp_path):
    db = Database(tmp_path / "t.db")
    await db.connect()
    try:
        logger = DBLogger(db)
        assert await logger.get_junction_load(30) == []
        now = time.time()
        await _insert(db, [
            # lane, vehicles, density, queued, wait, timestamp
            ("lane_A_west_in", 9, 90.0, 9, 99.0, now - 900),  # older than the window
            ("lane_A_west_in", 1, 10.0, 1, 30.0, now - 2),
            ("lane_A_north_in", 3, 30.0, 2, 10.0, now - 2),
            ("lane_A_west_in", 0, 0.0, 0, 0.0, now - 1),
            ("lane_A_north_in", 0, 0.0, 0, 0.0, now - 1),
            ("lane_AB_east", 0, 0.0, 0, 0.0, now - 1),       # leads into B
            ("unknown_lane", 5, 50.0, 5, 50.0, now - 1),
        ])
        a, b = await logger.get_junction_load(5)
        assert (a.junction_id, a.sample_count) == ("junctionA", 2)
        assert a.avg_waiting_time == 15.0  # (1*30 + 3*10) / 4 vehicles
        assert a.avg_queue_length == 1.5   # 3 queued over 2 ticks
        assert a.avg_density == 10.0
        assert (b.junction_id, b.avg_waiting_time, b.avg_queue_length) == ("junctionB", 0.0, 0.0)
    finally:
        await db.close()
