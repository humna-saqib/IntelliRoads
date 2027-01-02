"""
IntelliRoads – FastAPI main application entry point.

Initialises services, starts the background simulation loop, and exposes
the REST and WebSocket APIs.
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import os
from pathlib import Path
import time
from typing import AsyncGenerator

from fastapi import FastAPI, WebSocket, Depends, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import api_router
from app.core.database import Database
from app.core.junctions import JUNCTION_LANES
from app.core.state_store import InMemoryStateStore
from app.services.traci_session import TraCISession
from app.services.sumo_view import SumoView
from app.services.approach_lights import ApproachLights
from app.services.compare_service import compare_service
from app.services.vehicle_data_service import VehicleDataService
from app.core.threshold_config import threshold_config_service
from app.services.density_calculator import DensityCalculator
from app.services.congestion_detector import CongestionDetector
from app.services.signal_controller import SignalController
from app.services.kpi_service import KPIService
from app.services.db_logger import DBLogger
from app.services.emergency_detector import EmergencyVehicleDetector
from app.services.priority_controller import EmergencyPriorityController
from app.services.signal_preemption import SignalPreemption
from app.services.occupancy_calculator import OccupancyCalculator
from app.services.performance_metrics_service import PerformanceMetricsService
from app.services.prediction_service import PredictionService
from app.services.idle_pause import IdlePause
from app.services.rl_environment import RLEnvironment
from app.agent.dqn_agent import DQNAgent
from app.environment.sumo_environment import SUMOEnvironment
from app.controllers.dqn_controller import DQNController, ControllerMode
from app.controllers.fyp_dqn_controller import ai_model_failed, try_build_fyp_controller
from app.models.emergency import EmergencyResponse
from app.models.signal import SignalResponse
from app.websocket.manager import WebSocketManager, websocket_endpoint
from app.utils.logger import get_logger
from app.core.security import verify_ws_token, require_admin_password

logger = get_logger(__name__)


# ---------------------------------------------------------------------------
# Setup state store, WebSocket manager, and simulation loop task
# ---------------------------------------------------------------------------
state_store = InMemoryStateStore()
ws_manager = WebSocketManager()
sim_loop_task: asyncio.Task | None = None


async def close_alerts(detector: CongestionDetector, db_logger: DBLogger) -> bool:
    """End the open alerts before a pause, so the paused time is not stored as a jam.
    A road that is still full afterwards gets a new alert, but not when a person marked it resolved.
    False when one could not be stored: the pause must then wait for the next step."""
    try:
        for event in detector.get_all_active():
            await db_logger.close_alert(event)
            detector.resolve_event(event.id, keep_closed=False)
    except Exception as exc:  # noqa: BLE001
        logger.error(f"Open alerts could not be closed, so the pause waits: {exc}")
        return False
    return True


async def simulate_loop(
    session: TraCISession,
    data_service: VehicleDataService,
    density_calculator: DensityCalculator,
    congestion_detector: CongestionDetector,
    signal_controller: SignalController,
    kpi_service: KPIService,
    db_logger: DBLogger,
    emergency_detector: EmergencyVehicleDetector,
    priority_controller: EmergencyPriorityController,
    occupancy_calculator: OccupancyCalculator,
    performance_metrics_service: PerformanceMetricsService,
    rl_environment: RLEnvironment,
    dqn_controller: DQNController,
    prediction: PredictionService,
    store: InMemoryStateStore,
    manager: WebSocketManager,
    idle: IdlePause,
) -> None:
    """
    Background loop that advances the simulation, processes telemetry,
    updates the state store, and broadcasts to WebSocket clients.
    """
    logger.info("Simulation background loop started.")
    preemption = None  # created once live TraCI data is available
    approach_lights = None  # the same
    try:
        while True:
            # 0. Rest while nobody is watching (RUN_WHEN_WATCHED=1)
            if idle.due(manager.get_connection_count()) and await close_alerts(congestion_detector, db_logger):
                slept = await idle.rest()
                emergency_detector.shift(slept)
                prediction.shift(slept)

            start_time = time.time()

            # 1. Step simulation
            sim_time = session.step()

            # 2. Collect raw vehicle telemetry
            vehicles = data_service.collect_all()

            # 2.1. Readings for the 2 minute estimate. It only reads, and the
            #      calculation itself runs in another thread.
            if session.mock_mode:
                prediction.not_live()
            else:
                import traci  # type: ignore
                prediction.tick(traci, sim_time)

            # 2.2. Real light of every road, before a controller changes it, so
            #      it is the light the vehicles had on the way to these places.
            lights = None
            if not session.mock_mode:
                if approach_lights is None:
                    import traci  # type: ignore
                    approach_lights = ApproachLights(traci, JUNCTION_LANES)
                lights = approach_lights.read()

            # 2.5. Detect active emergency vehicles (ambulance/police/firetruck)
            approaching = None
            if not session.mock_mode:
                if preemption is None:
                    import traci  # type: ignore
                    preemption = SignalPreemption(traci, ("junctionA", "junctionB", "junctionC", "junctionD"))
                approaching = preemption.next_junctions(
                    v.vehicle_id for v in vehicles if v.sumo_vclass.lower() == "emergency"
                )
            active_emergency, emergency_events = emergency_detector.detect(
                vehicles,
                sim_time,
                None if approaching is None else {v: a[0] for v, a in approaching.items()},
            )
            emergency_response = EmergencyResponse(
                active_vehicles=active_emergency,
                recent_events=emergency_events,
                timestamp=time.time(),
            )

            # 3. Calculate density per lane
            density_response = density_calculator.calculate_all_densities(vehicles)

            # 4. Detect congestion events
            congestion_response = congestion_detector.detect(density_response)

            # 4.5. Compute lane occupancy (independent of signal control –
            #      purely observational for analytics/future RL state)
            occupancy_response = occupancy_calculator.calculate_all(vehicles)

            # 5. Adapt traffic signals using active controller mode (Rule-Based vs DQN).
            #    Timed for Response Optimization Metrics (controller_response_time).
            controller_timer_start = time.perf_counter()
            current_mode_str = await store.get_controller_mode()
            dqn_controller.set_mode(current_mode_str)

            # Junctions with an approaching emergency vehicle are held: the
            # normal controller takes no action on them this step.
            targets = None if approaching is None else preemption.plan(approaching, sim_time)
            held = set() if targets is None else preemption.held_junctions
            dqn_controller.held_junctions = held

            normal_signals = dqn_controller.control_step(
                density_response=density_response,
                vehicles=vehicles,
                occupancy_response=occupancy_response,
                throughput=1,
                epsilon=0.0,   # live signals: no random actions
            )
            # Held junctions had no controller decision: keep them out of the
            # decision log, the metrics and the training data.
            decided_signals = [s for s in normal_signals if s.junction_id not in held]
            normal_signals_response = SignalResponse(
                signals=decided_signals, timestamp=time.time()
            )

            # If control_step fell back internally (e.g. a DQN failure
            # dropped it to RULE_BASED), persist that so the next tick's
            # set_mode() call above doesn't just flip it back to DQN from
            # the stale stored value.
            actual_mode = dqn_controller.get_mode().value
            # A fall back caused by sumo-gui stopping is not stored: the next
            # step restarts the simulator and the chosen mode carries on.
            if actual_mode != current_mode_str and not session.simulator_died():
                await store.set_controller_mode(actual_mode)

            # 5.5. Resolve final signals: substitute priority GREEN for any
            #      junction with an active emergency vehicle, otherwise pass
            #      the normal decision through untouched. Separate layer —
            #      SignalController's own state is never mutated.
            phase_by_junction = None
            priority_vehicles = active_emergency
            if targets is not None:
                phase_by_junction = preemption.apply(sim_time)  # changes the real lights
                served = {t.vehicle_id for t in targets.values()}
                priority_vehicles = [v for v in active_emergency if v.vehicle_id in served]

            final_signals, priority_events = priority_controller.resolve_signals(
                normal_signals=normal_signals,
                active_emergency_vehicles=priority_vehicles,
                phase_by_junction=phase_by_junction,
                density_response=density_response,
                sim_time=sim_time,
            )
            controller_response_time_ms = (time.perf_counter() - controller_timer_start) * 1000.0
            signals_response = SignalResponse(signals=final_signals, timestamp=time.time())

            # 6. Compute overall dashboard KPIs
            kpis = kpi_service.compute_kpis(
                vehicles,
                density_response,
                congestion_response,
                sim_time,
                mock_mode=session.mock_mode,
                fetch_latency_ms=data_service.last_fetch_latency_ms,
            )

            # 6.5. Response Optimization Metrics – purely observational, reads
            #      the same tick's data but never influences signal control.
            tick_processing_time_ms = (time.time() - start_time) * 1000.0
            performance_snapshot = performance_metrics_service.record_tick(
                sim_time=sim_time,
                vehicles=vehicles,
                density_response=density_response,
                occupancy_response=occupancy_response,
                congestion_response=congestion_response,
                normal_signals=decided_signals,
                priority_events=priority_events,
                controller_response_time_ms=controller_response_time_ms,
                tick_processing_time_ms=tick_processing_time_ms,
            )

            # 6.6. RL Environment Preparation – observes the rule-based
            #      controller's behaviour and produces training-data
            #      transitions only. Does not control signals.
            rl_environment.forget(held)
            rl_experiences = rl_environment.step(
                sim_time=sim_time,
                vehicles=vehicles,
                density_response=density_response,
                occupancy_response=occupancy_response,
                congestion_response=congestion_response,
                normal_signals=decided_signals,
                throughput_tick=performance_snapshot.throughput_tick,
            )

            # 7. Update central thread-safe state store (final/merged signals –
            #    what the API and dashboard actually see)
            await store.update_all(
                vehicles=vehicles,
                density=density_response,
                congestion=congestion_response,
                signals=signals_response,
                kpis=kpis,
                sim_time=sim_time,
                emergency=emergency_response,
                occupancy=occupancy_response,
                performance=performance_snapshot,
                lights=lights,
            )

            # 7.5. Persist telemetry to SQLite for historical/RL data collection.
            #      signal_decisions logs the pure normal decision, so normal
            #      vs. emergency-override history stays distinguishable.
            try:
                await db_logger.log_tick(
                    sim_time=sim_time,
                    vehicles=vehicles,
                    density_response=density_response,
                    congestion_response=congestion_response,
                    signals_response=normal_signals_response,
                    occupancy_response=occupancy_response,
                )
                await db_logger.log_emergency_events(emergency_events)
                await db_logger.log_priority_events(priority_events)
                await db_logger.log_performance_metrics(performance_snapshot)
                await db_logger.log_rl_experiences(rl_experiences)
            except Exception as exc:  # noqa: BLE001
                logger.error(f"DB logging failed for this tick: {exc}")
            idle.fresh()  # only now: waiting requests also read the database

            # 8. Broadcast state snapshot to all connected WebSocket clients
            snapshot = await store.get_full_snapshot()
            await manager.broadcast(snapshot)

            # Control tick frequency (~1.0 second step length)
            elapsed = time.time() - start_time
            sleep_time = max(1.0 - elapsed, 0.05)
            await asyncio.sleep(sleep_time)

    except asyncio.CancelledError:
        logger.info("Simulation loop task was cancelled.")
    except Exception as exc:
        logger.exception(f"Fatal error in simulation loop: {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """
    Lifespan events: handles SUMO startup, background task, and graceful shutdown.
    """
    global sim_loop_task

    require_admin_password()

    # Set up paths for SUMO configuration
    cwd = Path.cwd()
    config_candidates = [
        cwd / "sumo" / "config" / "intelliroads.sumocfg",
        cwd / "backend" / "sumo" / "config" / "intelliroads.sumocfg",
        Path(__file__).parent.parent / "sumo" / "config" / "intelliroads.sumocfg",
    ]

    config_path = config_candidates[0]
    for candidate in config_candidates:
        if candidate.exists():
            config_path = candidate
            break

    # Respect an existing SUMO_USE_GUI env var if the operator has set one
    # (e.g. to "1" on a local machine with a display). Default to headless
    # SUMO otherwise: sumo-gui requires a display server, so unconditionally
    # forcing it here silently breaks live data in any headless environment
    # (Codespaces, CI, most servers) — the failed launch was previously
    # caught by the broad except below and mistaken for "no SUMO available",
    # falling back to mock mode even when SUMO itself was installed fine.
    os.environ.setdefault("SUMO_USE_GUI", "false")

    # Initialise TraCI session and dependencies
    # SUMO_VIEW=1: run the live simulator as sumo-gui so the site can show its picture.
    sumo_view = SumoView.from_env()
    session = TraCISession(config_path=config_path, step_length=1.0, view=sumo_view)
    
    try:
        session.start()
    except Exception as exc:
        logger.warning(
            f"Failed to start SUMO session: {exc}. "
            f"Will fallback completely to MOCK data."
        )
        # Force mock mode on connection error
        session._mock_mode = True
        session._connected = True

    data_service = VehicleDataService(session)
    density_calculator = DensityCalculator(threshold_config=threshold_config_service)
    congestion_detector = CongestionDetector(threshold_config=threshold_config_service)
    signal_controller = SignalController(session)
    kpi_service = KPIService()
    emergency_detector = EmergencyVehicleDetector()
    priority_controller = EmergencyPriorityController()
    occupancy_calculator = OccupancyCalculator(session)
    performance_metrics_service = PerformanceMetricsService(session)
    rl_environment = RLEnvironment()

    # Initialise Modular DQN RL Architecture
    sumo_env = SUMOEnvironment(session)
    dqn_agent = DQNAgent()
    # Load trained model checkpoint weights (dqn_episode_0950.pt)
    from app.agent.dqn_agent import DEFAULT_MODEL_PATH
    if DEFAULT_MODEL_PATH.exists():
        dqn_agent.load(DEFAULT_MODEL_PATH)
        logger.info(f"Loaded final trained DQN model checkpoint from {DEFAULT_MODEL_PATH}")
    dqn_controller = DQNController(
        session=session,
        environment=sumo_env,
        agent=dqn_agent,
        rule_based_controller=signal_controller,
        mode=ControllerMode.DQN,
    )
    # Final FYP model (obs-v2 Double DQN, the one evaluated in the final report) drives the live signals through the
    # safe action layer. Falls back to the legacy demo controller if SUMO is in mock mode, the model file is missing or
    # altered, or INTELLIROADS_DQN_MODEL=legacy is set.
    fyp_controller = try_build_fyp_controller(session, signal_controller, ControllerMode.DQN)
    if fyp_controller is not None:
        dqn_controller = fyp_controller
        logger.info("Live DQN mode now uses the final obs-v2 FYP model.")
    elif ai_model_failed(session):
        dqn_controller.locked_rule_based = True
        dqn_controller.set_mode(ControllerMode.RULE_BASED)
        await state_store.set_controller_mode(ControllerMode.RULE_BASED.value)
        logger.error("DDQN model could not be loaded: the rule-based system controls the lights.")

    # Connect the SQLite telemetry database (Sprint 2 logging layer)
    database = Database()
    await database.connect()
    db_logger = DBLogger(database)

    # Share state store, ws manager, db logger, and dqn controller with FastAPI application state
    app.state.session = session
    if sumo_view is not None and session.mock_mode:
        sumo_view.fail("SUMO is not running.")
    app.state.sumo_view = sumo_view
    app.state.store = state_store
    app.state.ws_manager = ws_manager
    app.state.db_logger = db_logger
    app.state.dqn_controller = dqn_controller
    app.state.congestion_detector = congestion_detector
    app.state.prediction = PredictionService()
    app.state.idle = IdlePause.from_env()

    # Start simulation loop in the background
    sim_loop_task = asyncio.create_task(
        simulate_loop(
            session=session,
            data_service=data_service,
            density_calculator=density_calculator,
            congestion_detector=congestion_detector,
            signal_controller=signal_controller,
            kpi_service=kpi_service,
            db_logger=db_logger,
            emergency_detector=emergency_detector,
            priority_controller=priority_controller,
            occupancy_calculator=occupancy_calculator,
            performance_metrics_service=performance_metrics_service,
            rl_environment=rl_environment,
            dqn_controller=dqn_controller,
            prediction=app.state.prediction,
            store=state_store,
            manager=ws_manager,
            idle=app.state.idle,
        )
    )

    yield

    # Clean up on shutdown
    logger.info("Shutting down application...")
    compare_service.close()
    if sim_loop_task:
        sim_loop_task.cancel()
        try:
            await sim_loop_task
        except asyncio.CancelledError:
            pass

    session.close()
    await database.close()
    logger.info("Application teardown complete.")


# Create FastAPI application instance
app = FastAPI(
    title="IntelliRoads Adaptive Traffic Control System",
    description="Sprint 1 - Core Traffic Optimization Pipeline API",
    version="1.0.0",
    lifespan=lifespan,
)

# Enable CORS for frontend dashboard communication
allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
if allowed_origins_env:
    allowed_origins = [o.strip() for o in allowed_origins_env.split(",") if o.strip()]
else:
    allowed_origins = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(api_router)


# Expose root endpoint
@app.get("/")
def read_root():
    return {
        "message": "IntelliRoads Adaptive Traffic Control System API is running.",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/health",
    }


# Health check endpoint
@app.get("/health")
def read_health():
    return {"status": "ok", "timestamp": time.time()}


# WebSocket live update stream endpoint
@app.websocket("/ws/live")
async def ws_live(websocket: WebSocket, token: str | None = None):
    if not verify_ws_token(token):
        await websocket.close(code=1008)
        return
    await app.state.idle.seen()
    await websocket_endpoint(websocket, ws_manager, state_store)


if __name__ == "__main__":
    import uvicorn
    # Make sure logs directory exists
    os.makedirs("logs", exist_ok=True)
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False)
