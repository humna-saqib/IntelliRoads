"""The limits saved for a junction count on all 4 roads into it, also on the roads from another junction."""

from __future__ import annotations

import json

import pytest

from app.core.junctions import JUNCTION_LANES, LANE_TO_JUNCTION
from app.core.threshold_config import JunctionThresholds, ThresholdConfigService, junction_for_lane
from app.models.density import DensityLevel, DensityResponse, LaneDensity
from app.services.congestion_detector import CongestionDetector
from app.services.density_calculator import DensityCalculator
from app.services.signal_controller import SignalController
from app.services.traffic_state_service import INTERSECTION_INCOMING_LANES

LOW_LIMITS = JunctionThresholds(low_threshold=5, medium_threshold=10, congestion_threshold=12)


def test_each_road_belongs_to_the_junction_it_leads_into():
    assert {lane: junction_for_lane(lane) for lane in LANE_TO_JUNCTION} == LANE_TO_JUNCTION
    assert junction_for_lane("lane_AB_east") == "junctionB" and junction_for_lane("lane_AB_west") == "junctionA"
    assert junction_for_lane("lane_out_A_0") is None
    # the lights read the same 4 roads
    assert {j: sorted(lanes) for j, lanes in INTERSECTION_INCOMING_LANES.items()} == \
        {j: sorted(lanes) for j, lanes in JUNCTION_LANES.items()}


@pytest.mark.parametrize("junction", JUNCTION_LANES)
def test_saved_limits_count_on_all_4_roads_and_no_other(tmp_path, junction):
    path = tmp_path / "threshold_config.json"
    path.write_text(json.dumps({junction: LOW_LIMITS.model_dump()}))      # a file saved before this change
    config = ThresholdConfigService(path)
    calculator, detector = DensityCalculator(threshold_config=config), CongestionDetector(threshold_config=config)
    high = {lane for lane in LANE_TO_JUNCTION if calculator.get_density_level(15.0, lane) == DensityLevel.HIGH}
    jams = {lane for lane in LANE_TO_JUNCTION if detector.detect_for_intersection(lane, 15.0).status == "CONGESTED"}
    assert high == jams == set(JUNCTION_LANES[junction])


def test_default_limits_change_nothing(tmp_path):
    config = ThresholdConfigService(tmp_path / "none.json")
    plain, configured = DensityCalculator(), DensityCalculator(threshold_config=config)
    for lane in LANE_TO_JUNCTION:
        assert config.get_for_lane(lane) == JunctionThresholds()
        for density in (0, 19.9, 20, 39.9, 40, 40.1, 90):
            assert configured.get_density_level(density, lane) == plain.get_density_level(density, lane)


def test_the_rules_use_the_saved_limits_of_a_road_between_junctions(tmp_path):
    config = ThresholdConfigService(tmp_path / "t.json")
    config.set("junctionB", LOW_LIMITS)
    calculator = DensityCalculator(threshold_config=config)
    lanes = [LaneDensity(lane_id=lane, vehicle_count=6, lane_length_km=0.4, density=density,
                         level=calculator.get_density_level(density, lane))
             for lane, density in (("lane_AB_east", 15.0), ("lane_B_east_in", 4.0))]
    level = SignalController.get_density_level_for_active_direction(
        None, "junctionB", 0, DensityResponse(lanes=lanes, average_density=9.5))
    assert level == DensityLevel.HIGH
