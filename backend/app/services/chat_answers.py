"""
IntelliRoads - answers of the traffic assistant, built only from live and stored data.
"""

from __future__ import annotations

import time
from collections import Counter
from typing import Any, Dict, List, Optional

from app.core.junctions import JUNCTION_LANES, LANE_TO_JUNCTION
from app.core.state_store import InMemoryStateStore
from app.models.congestion import CongestionEvent
from app.services.chat_intents import (
    JUNCTION_NAMES, MAX_ALERT_MINUTES, MAX_ALERTS, MAX_MINUTES, READY_QUESTIONS, ChatRequest,
)
from app.services.db_logger import DBLogger
from app.services.prediction_service import PredictionService

STALE_SECONDS = 15.0
TITLES = {q["intent"]: q["label"].rstrip("?") for q in READY_QUESTIONS} | {
    "traffic_now": "Traffic now",
    "busiest_junction": "Busiest junction now",
    "average_wait": "Average wait now",
    "emergency_now": "Emergency vehicles now",
    "controller": "Control of the lights",
    "vehicle_count": "Vehicles on the road now",
    "prediction": "Estimate for 2 minutes from now",
}
_KIND_NAMES = {
    "car": ("car", "cars"), "motorcycle": ("motorcycle", "motorcycles"), "bus": ("bus", "buses"),
    "emergency": ("emergency vehicle", "emergency vehicles"), None: ("vehicle", "vehicles"),
}
_EMERGENCY_NAMES = {
    "AMBULANCE": "ambulance", "POLICE": "police car", "FIRETRUCK": "fire truck", "UNKNOWN": "emergency vehicle",
}
_DIRECTIONS = {"N": "from north", "S": "from south", "E": "from east", "W": "from west"}


class NoData(Exception):
    """The data for this answer cannot be read now. The text is shown to the user."""


def place_name(junction_id: str) -> str:
    return f"{JUNCTION_NAMES[junction_id]} ({junction_id[-1]})"


def _many(number: int, one: str, more: Optional[str] = None) -> str:
    return f"{number} {one if number == 1 else more or one + 's'}"


def _is_are(number: int) -> str:
    return "is" if number == 1 else "are"


def _names(junction_ids: List[str]) -> str:
    names = [place_name(j) for j in junction_ids]
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


class ChatAnswers:
    """One method per intent. Each returns title, text, facts, items and the time of the data."""

    def __init__(self, store: InMemoryStateStore, db_logger: Optional[DBLogger],
                 prediction: Optional[PredictionService] = None) -> None:
        self._store = store
        self._db = db_logger
        self._prediction_service = prediction

    async def answer(self, request: ChatRequest) -> Dict[str, Any]:
        intent = request.intent
        # A past period changes "now" questions into a summary of that period.
        if request.minutes is not None and intent not in ("last_alerts", "controller", "prediction"):
            intent = "summary"
        result = {"intent": intent, "title": TITLES[intent], "facts": [], "items": [], "data_time": None}
        try:
            result.update(await getattr(self, f"_{intent}")(request))
        except NoData as reason:
            result["text"] = str(reason)
            result["ok"] = False
        else:
            result["ok"] = True
        return result

    # -- reading ---------------------------------------------------------------

    async def _live(self) -> Dict[str, Any]:
        """All live values of one moment, so the numbers in an answer fit together."""
        snapshot = await self._store.get_full_snapshot()
        if not snapshot["kpis"]:
            raise NoData("The live data is not ready yet. Please ask again in a few seconds.")
        return snapshot

    def _database(self) -> DBLogger:
        if self._db is None:
            raise NoData("The stored data cannot be read now. Please try again later.")
        return self._db

    @staticmethod
    def _now_answer(live: Dict[str, Any], text: str, facts: Optional[Dict[str, str]] = None, **more) -> Dict[str, Any]:
        if time.time() - live["timestamp"] > STALE_SECONDS:
            text = f"The live data has stopped. These are the last known values. {text}"
        if live["kpis"]["data_source"] != "LIVE":
            text += " This is sample data, because the simulator is not connected."
        rows = [{"label": label, "value": value} for label, value in (facts or {}).items()]
        return {"text": text, "facts": rows, "data_time": live["timestamp"], **more}

    @staticmethod
    def _jams(live: Dict[str, Any], junction_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Every full road, also when a person marked its alert resolved."""
        return [
            e for e in live["congestion"].get("events", [])
            if e["status"] == "CONGESTED"
            and (junction_id is None or LANE_TO_JUNCTION.get(e["intersection_id"]) == junction_id)
        ]

    def _active_alerts(self, live: Dict[str, Any], junction_id: Optional[str] = None) -> List[Dict[str, Any]]:
        return [e for e in self._jams(live, junction_id) if e["resolved_at"] is None]

    # -- answers about this moment -----------------------------------------------

    async def _traffic_now(self, request: ChatRequest) -> Dict[str, Any]:
        if request.junction_id:
            return await self._junction_status(request)
        live = await self._live()
        kpis = live["kpis"]
        levels = {lane["level"] for lane in live["density"].get("lanes", [])}
        jams = len(self._jams(live))
        if jams:
            state = f"There {_is_are(jams)} {_many(jams, 'traffic jam')} now."
        elif "HIGH" in levels:
            state = "Traffic is busy now, with no traffic jam."
        elif "MEDIUM" in levels:
            state = "Traffic is moderate now, with no traffic jam."
        else:
            state = "Traffic is light now, with no traffic jam."
        total = kpis["total_vehicles"]
        text = f"{state} There {_is_are(total)} {_many(total, 'vehicle')} on the road."
        if total:
            text += (
                f" The average speed is {kpis['average_speed']:.1f} m/s"
                f" and the average wait is {kpis['average_wait_time']:.1f} seconds."
            )
        return self._now_answer(live, text, {
            "Vehicles": str(total),
            "Average speed": f"{kpis['average_speed']:.1f} m/s",
            "Average wait": f"{kpis['average_wait_time']:.1f} s",
            "Active alerts": str(kpis["active_alerts"]),
        })

    async def _busiest_junction(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        ranked = sorted(live["intersections"], key=lambda j: (-j["vehicle_count"], -j["density"]))
        facts = {place_name(j["id"]): _many(j["vehicle_count"], "vehicle") for j in ranked}
        top = ranked[0]
        if top["vehicle_count"] == 0:
            return self._now_answer(live, "No junction is busy now. No vehicles are near the junctions.", facts)
        text = (
            f"{place_name(top['id'])} is the busiest junction now, with "
            f"{_many(top['vehicle_count'], 'vehicle')} on its roads."
        )
        same = [j for j in ranked[1:] if j["vehicle_count"] == top["vehicle_count"]]
        if same:
            text += f" {place_name(same[0]['id'])} has the same number."
        if top["congestion_status"] == "CONGESTED":
            text += " It has a traffic jam."
        fewest = ranked[-1]["vehicle_count"]
        if fewest < top["vehicle_count"]:
            quiet = [j["id"] for j in ranked if j["vehicle_count"] == fewest]
            text += f" {_names(quiet)} {_is_are(len(quiet))} the quietest, with {_many(fewest, 'vehicle')}{' each' * (len(quiet) > 1)}."
        return self._now_answer(live, text, facts)

    async def _average_wait(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        if not request.junction_id:
            wait, total = live["kpis"]["average_wait_time"], live["kpis"]["total_vehicles"]
            where = "on the road"
        else:
            wait, total = self._junction_wait(live, request.junction_id)
            where = f"at {place_name(request.junction_id)}"
        if not total:
            return self._now_answer(live, f"No vehicles are {where} now, so there is no wait.", {"Vehicles": "0"})
        text = f"The average wait {where} is {wait:.1f} seconds now, for {_many(total, 'vehicle')}."
        facts = {"Average wait": f"{wait:.1f} s", "Vehicles": str(total)}
        if not request.junction_id:
            waits = {j: f"{self._junction_wait(live, j)[0]:.1f}" for j in JUNCTION_NAMES}
            ranked = sorted(waits, key=lambda j: -float(waits[j]))
            longest, shortest = waits[ranked[0]], waits[ranked[-1]]
            if longest == shortest:
                text += f" It is {longest} seconds at every junction."
            else:
                text += (
                    f" It is longest at {_names([j for j in ranked if waits[j] == longest])}, {longest} seconds,"
                    f" and shortest at {_names([j for j in ranked if waits[j] == shortest])}, {shortest} seconds."
                )
            facts |= {place_name(j): f"{waits[j]} s" for j in ranked}
        return self._now_answer(live, text, facts)

    @staticmethod
    def _junction_wait(live: Dict[str, Any], junction_id: str) -> tuple[float, int]:
        lanes = JUNCTION_LANES[junction_id]
        waits = [v["waiting_time"] for v in live["vehicles"] if v["lane_id"] in lanes]
        return (sum(waits) / len(waits) if waits else 0.0), len(waits)

    async def _emergency_now(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        active = [
            v for v in live["emergency"].get("active_vehicles", [])
            if request.junction_id in (None, v["junction_id"])
        ]
        where = f" near {place_name(request.junction_id)}" if request.junction_id else " on the road"
        if not active:
            return self._now_answer(live, f"No. There is no emergency vehicle{where} now.", {"Emergency vehicles": "0"})
        text = f"Yes. There {_is_are(len(active))} {_many(len(active), 'emergency vehicle')}{where} now."
        for v in active:
            name = _EMERGENCY_NAMES.get(v["vehicle_type"], "emergency vehicle")
            place = f" near {place_name(v['junction_id'])}" if v["junction_id"] in JUNCTION_NAMES else ""
            text += f" {_capital(name)}{place}, speed {v['speed']:.1f} m/s."
        return self._now_answer(live, text, {"Emergency vehicles": str(len(active))})

    async def _controller(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        by_ai = await self._store.get_controller_mode() == "DQN"
        name = "DDQN AI" if by_ai else "Rules"
        text = "The DDQN AI controls the lights now." if by_ai else "The fixed rules control the lights now."
        held = [
            s["junction_id"] for s in live["signals"].get("signals", [])
            if s["priority_override"] and s["junction_id"] in JUNCTION_NAMES
        ]
        for junction_id in held:
            text += f" At {place_name(junction_id)} an emergency vehicle has priority."
        return self._now_answer(live, text, {"Control": name, "Emergency priority": _many(len(held), "junction")})

    async def _junction_status(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        junction = next(j for j in live["intersections"] if j["id"] == request.junction_id)
        name, count = place_name(junction["id"]), junction["vehicle_count"]
        wait, _ = self._junction_wait(live, junction["id"])
        jams = len(self._jams(live, junction["id"]))
        text = f"There {_is_are(count)} {_many(count, 'vehicle')} on the roads to {name}."
        if count:
            text += (
                f" The average wait is {wait:.1f} seconds."
                f" The fullest road has {junction['density']:.1f} vehicles per km."
            )
        text += f" There {_is_are(jams)} {_many(jams, 'traffic jam')} here now." if jams else " There is no traffic jam here."
        return self._now_answer(live, text, {
            "Vehicles": str(count),
            "Average wait": f"{wait:.1f} s",
            "Fullest road": f"{junction['density']:.1f} vehicles per km",
            "Active alerts": str(len(self._active_alerts(live, junction["id"]))),
        }, title=f"Traffic at {name}")

    async def _vehicle_count(self, request: ChatRequest) -> Dict[str, Any]:
        live = await self._live()
        kind, lanes = request.vehicle_type, JUNCTION_LANES.get(request.junction_id or "")
        vehicles = [v for v in live["vehicles"] if lanes is None or v["lane_id"] in lanes]
        chosen = [v for v in vehicles if kind is None or v["vehicle_type"] == kind.upper()]
        number, waiting = len(chosen), sum(1 for v in chosen if v["waiting_time"] > 0)
        where = f"on the roads to {place_name(request.junction_id)}" if request.junction_id else "on the road"
        text = f"There {_is_are(number)} {_many(number, *_KIND_NAMES[kind])} {where} now."
        if number:
            text += f" {waiting or 'None'} of them {_is_are(waiting)} standing still and waiting."
        facts = {_capital(_KIND_NAMES[kind][1]): str(number), "Waiting": str(waiting)}
        if kind:
            text += f" All types together: {len(vehicles)}."
            facts["All vehicles"] = str(len(vehicles))
        return self._now_answer(live, text, facts)

    # -- the estimate for 2 minutes from now -------------------------------------------

    async def _prediction(self, request: ChatRequest) -> Dict[str, Any]:
        """The same numbers and the same warning as on the Analytics page."""
        if self._prediction_service is None:
            raise NoData("The estimate is not ready yet. Please ask again in a few seconds.")
        estimate = self._prediction_service.snapshot()
        only = "I can only estimate 2 minutes ahead."
        if estimate["status"] != "ready":
            raise NoData(f"{only} {estimate['message']}")
        rows = [r for r in estimate["junctions"] if request.junction_id in (None, r["id"])]
        parts = [f"{place_name(r['id'])} {r['expected']:.1f}, {r['change']}" for r in rows]
        return {
            "text": f"{only} Vehicles per km expected on the busiest road, compared with the last minute: {'; '.join(parts)}. "
                    f"{estimate['reading']} {estimate['note']}",
            "facts": [{"label": place_name(r["id"]), "value": f"now {r['now']:.1f}, expected {r['expected']:.1f}"} for r in rows],
            "data_time": estimate["made_at"],
        }

    # -- answers from stored data --------------------------------------------------

    async def _last_alerts(self, request: ChatRequest) -> Dict[str, Any]:
        database, now = self._database(), time.time()
        if request.minutes is not None and not 1 <= request.minutes <= MAX_ALERT_MINUTES:
            raise NoData("I can look back at most 48 hours for alerts. Please ask for a shorter time.")
        wanted = 5 if request.count is None else request.count
        count = min(max(wanted, 1), MAX_ALERTS)
        since = now - request.minutes * 60 if request.minutes else None
        live = await self._store.get_full_snapshot()
        # The true number of active alerts, not only those in the list below.
        active = self._active_alerts(live, request.junction_id)
        started = await database.count_alerts(since, request.junction_id) if since else None
        if started == 0 and active:  # a jam that began before the period is still a jam
            newest = sorted(active, key=lambda e: -e["timestamp"])
            events = [CongestionEvent(**e) for e in newest[:count]]
        else:
            events = await database.get_congestion_history(
                start_time=since, intersection_id=request.junction_id, limit=count,
            )
        active_ids = {e["id"] for e in active}
        items = []
        for e in events:
            junction_id = LANE_TO_JUNCTION.get(e.intersection_id)
            items.append({
                "junction": place_name(junction_id) if junction_id else e.intersection_id,
                "lane_id": e.intersection_id,
                "direction": _DIRECTIONS.get(e.direction or "", ""),
                "density": round(e.density_value, 1),
                "limit": e.threshold,
                "started_at": e.timestamp,
                "cleared_at": e.resolved_at,
                # An alert left open by a restart of the server is not active any more.
                "active": e.resolved_at is None and e.id in active_ids,
            })
        where = f" at {place_name(request.junction_id)}" if request.junction_id else ""
        period = f" in the last {_many(request.minutes, 'minute')}" if request.minutes else ""
        older = sum(1 for e in active if since and e["timestamp"] < since)
        if not items:
            text = f"There are no alerts{where}{period}."
        elif started == 0:
            text = f"No new alerts started{where}{period}. {_many(older, 'older alert')} {_is_are(older)} still active now."
        else:
            text = f"{_many(started, 'alert')} started{where}{period}. " if started else ""
            text += f"{len(active) or 'No'} {'alert' if len(active) == 1 else 'alerts'} {_is_are(len(active))} active now"
            text += f", and {older} of them started earlier." if older else "."
            if started is None or started > len(items):
                shown = "Here is the last alert" if len(items) == 1 else f"Here are the last {len(items)} alerts"
                text += f" {shown}{'' if period else where}."
        if len(active) > 1 and not request.junction_id:
            by_junction = Counter(LANE_TO_JUNCTION.get(e["intersection_id"]) for e in active)
            most = max(by_junction.values())
            top = sorted(j for j, n in by_junction.items() if n == most and j)
            if len(by_junction) == 1 and top:
                text += f" All active alerts are at {_names(top)}."
            elif len(top) == len(JUNCTION_NAMES):
                text += f" Every junction has {most}."
            elif top:
                text += f" {_names(top)} {'has' if len(top) == 1 else 'have'} the most now, with {most}{' each' * (len(top) > 1)}."
        full = len(self._jams(live, request.junction_id)) - len(active)
        if full:
            text += (
                f" {_many(full, 'road')} {_is_are(full)} still congested, but "
                f"{'its alert was' if full == 1 else 'their alerts were'} marked resolved."
            )
        if wanted > MAX_ALERTS:
            text += f" I can show at most {MAX_ALERTS}."
        return {"text": text, "items": items, "data_time": now, "title": f"Last alerts{where}"}

    async def _summary(self, request: ChatRequest) -> Dict[str, Any]:
        minutes = 30 if request.minutes is None else request.minutes
        if not 1 <= minutes <= MAX_MINUTES:
            raise NoData(f"I can look back at most {MAX_MINUTES} minutes. Please ask for a shorter time.")
        database, now = self._database(), time.time()
        totals = await database.get_recent_totals(now - minutes * 60, request.junction_id)
        period = f"the last {_many(minutes, 'minute')}"
        title = f"Summary of {period}"
        if not totals["ticks"]:
            return {"text": f"There is no stored data for {period}.", "data_time": now, "title": title}
        loads = {load.junction_id: load for load in await database.get_junction_load(minutes)}
        alerts = _many(totals["alerts"], "new alert")
        since = now - minutes * 60
        active = self._active_alerts(await self._store.get_full_snapshot(), request.junction_id)
        older = sum(1 for e in active if e["timestamp"] < since)
        if request.junction_id:
            name, load = place_name(request.junction_id), loads.get(request.junction_id)
            title += f" at {name}"
            if load is None:
                return {"text": f"There is no stored data for {name} in {period}.", "data_time": now, "title": title}
            text = (
                f"In {period} the average wait at {name} was {load.avg_waiting_time:.1f} seconds "
                f"and there {'was' if totals['alerts'] == 1 else 'were'} {alerts}."
            )
            facts = {
                "Average wait": f"{load.avg_waiting_time:.1f} s",
                "Average queue": f"{load.avg_queue_length:.1f} vehicles",
                "New alerts": str(totals["alerts"]),
            }
        else:
            text = (
                f"In {period} {_many(totals['finished'], 'vehicle')} finished the trip. "
                f"The average wait was {totals['wait']:.1f} seconds. There "
                f"{'was' if totals['alerts'] == 1 else 'were'} {alerts} and "
                f"{_many(totals['emergency'], 'emergency vehicle')}."
            )
            facts = {
                "Vehicles finished": str(totals["finished"]),
                "Average wait": f"{totals['wait']:.1f} s",
                "New alerts": str(totals["alerts"]),
                "Emergency vehicles": str(totals["emergency"]),
            }
            top = max(loads.values(), key=lambda load: load.avg_density, default=None)
            if top is not None and top.avg_density > 0:
                text += f" {place_name(top.junction_id)} was the busiest junction."
                facts["Busiest junction"] = place_name(top.junction_id)
        if older:
            text += f" {_many(older, 'older alert')} {_is_are(older)} still active now."
        if totals["minutes_with_data"] < minutes - 1:
            text += f" There is data for only {_many(totals['minutes_with_data'], 'minute')} of this time."
        return {
            "text": text, "data_time": now, "title": title,
            "facts": [{"label": label, "value": value} for label, value in facts.items()],
        }
