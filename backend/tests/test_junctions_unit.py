"""Junction names and counts."""

from __future__ import annotations

import re
from pathlib import Path

from app.core.database import Database
from app.core.junctions import JUNCTION_LANES, LANE_TO_JUNCTION
from app.models.congestion import CongestionEvent, CongestionResponse
from app.models.density import DensityLevel, DensityResponse, LaneDensity
from app.services.db_logger import DBLogger
from app.services.kpi_service import KPIService

ROOT = Path(__file__).resolve().parents[2]


def _density(lanes):
    return DensityResponse(
        lanes=[
            LaneDensity(lane_id=lane, vehicle_count=1, lane_length_km=0.3, density=3.3,
                        level=DensityLevel.LOW, timestamp=1.0)
            for lane in lanes
        ],
        timestamp=1.0,
    )


def test_map_matches_the_road_network():
    net = (ROOT / "backend/sumo/network/intelliroads.net.xml").read_text()
    expected = {
        f"lane_{m.group(1)}": m.group(2)
        for m in re.finditer(r'<edge id="edge_(\w+)" from="\w+" to="(junction[A-D])"', net)
    }
    assert LANE_TO_JUNCTION == expected
    assert len(LANE_TO_JUNCTION) == 16


def test_dashboard_map_matches_backend_map():
    source = (ROOT / "frontend/src/utils/junctions.ts").read_text()
    for junction, lanes in JUNCTION_LANES.items():
        row = re.search(rf"  {junction}: \[(.*?)\]", source).group(1)
        assert re.findall(r"lane_\w+", row) == lanes


def test_active_junctions_counts_junctions_not_lanes():
    kpis = KPIService().compute_kpis(
        [], _density(LANE_TO_JUNCTION), CongestionResponse(events=[], timestamp=1.0), sim_time=1.0
    )
    assert kpis.active_intersections == 4


async def test_history_filter_by_junction(tmp_path):
    db = Database(tmp_path / "t.db")
    await db.connect()
    try:
        logger = DBLogger(db)
        events = [
            CongestionEvent(id=f"e_{lane}", intersection_id=lane, status="CONGESTED",
                            density_value=50.0, threshold=40.0, timestamp=1.0)
            for lane in LANE_TO_JUNCTION
        ]
        await logger._log_congestion_events(1.0, CongestionResponse(events=events, timestamp=1.0), 1.0)
        await db.connection.commit()
        rows = await logger.get_congestion_history(intersection_id="junctionB")
        assert sorted(r.intersection_id for r in rows) == sorted(JUNCTION_LANES["junctionB"])
    finally:
        await db.close()
