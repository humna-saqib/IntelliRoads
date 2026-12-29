"""
IntelliRoads - what the traffic assistant can be asked, and a local word match.

Every question, typed or from a button, becomes a list of ChatRequest objects: one
of a few fixed read only intents plus parameters. Nothing here reads traffic data.
"""

from __future__ import annotations

import difflib
import re
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictInt

JunctionId = Literal["junctionA", "junctionB", "junctionC", "junctionD"]
JUNCTION_NAMES: Dict[str, str] = {
    "junctionA": "Northwest Square",
    "junctionB": "Northeast Plaza",
    "junctionC": "Southeast Gateway",
    "junctionD": "Southwest Crossing",
}

DataIntent = Literal[
    "traffic_now", "busiest_junction", "last_alerts", "average_wait", "emergency_now",
    "controller", "summary", "junction_status", "vehicle_count", "prediction",
]
# Questions that get a fixed reply and no data.
OtherIntent = Literal["change_request", "off_topic", "help"]

MAX_REQUESTS = 4          # one question can ask about all four junctions
MAX_QUESTION_LENGTH = 300
MAX_ALERTS = 10
MAX_MINUTES = 120         # same limit as the Reports page
MAX_ALERT_MINUTES = 2880  # live readings are kept for 48 hours

READY_QUESTIONS = [
    {"intent": "traffic_now", "label": "How is traffic now?"},
    {"intent": "busiest_junction", "label": "Which junction is busiest?"},
    {"intent": "last_alerts", "label": "Show the last 5 alerts"},
    {"intent": "average_wait", "label": "What is the average wait now?"},
    {"intent": "emergency_now", "label": "Is an emergency vehicle on the road?"},
    {"intent": "controller", "label": "Who controls the lights?"},
    {"intent": "summary", "label": "Summary of the last 30 minutes"},
    {"intent": "junction_status", "label": "Traffic at one junction"},
]


class ChatParams(BaseModel):
    """Parameters shared by buttons and the AI answer. Unknown keys and wrong types are refused."""

    model_config = ConfigDict(extra="forbid")

    junction_id: Optional[JunctionId] = None
    minutes: Optional[StrictInt] = None
    count: Optional[StrictInt] = None
    vehicle_type: Optional[Literal["car", "motorcycle", "bus", "emergency"]] = None


class ChatRequest(ChatParams):
    intent: DataIntent


class UnderstoodItem(ChatParams):
    intent: Literal[DataIntent, OtherIntent]


class Understood(BaseModel):
    """The only shape accepted from the AI service."""

    model_config = ConfigDict(extra="forbid")

    intents: List[UnderstoodItem] = Field(..., min_length=1, max_length=MAX_REQUESTS)


# ---------------------------------------------------------------------------
# Local word match. It accepts a question only when every word is known, so
# "traffic in London" is not answered with the traffic of this site.
# ---------------------------------------------------------------------------
# "square" or "crossing" alone can mean other things ("Times Square"), so it needs "the" or "at".
_JUNCTION_PATTERNS = {
    "junctionA": r"north ?west( square)?( a)?|nw|(the|at) square|(junction|intersection) a",
    "junctionB": r"north ?east( plaza)?( b)?|ne|(the|at) plaza|(junction|intersection) b|b",
    "junctionC": r"south ?east( gateway)?( c)?|se|(the|at) gateway|(junction|intersection) c|c",
    "junctionD": r"south ?west( crossing)?( d)?|sw|(the|at) crossing|(junction|intersection) d|d",
}
# "a" is a junction only where it cannot be an article: in "A and B", or after "at" with no noun behind it.
_LETTER_A = re.compile(
    r"(?<!junction )(?<!intersection )\b(?:"
    r"^a$|a(?= (?:(?:and|or|vs|versus) )?(?:(?:at|junction) )?[bcd]\b)"
    r"|(?:(?<=\b[bcd] )|(?<=\b[bcd] and )|(?<=\b[bcd] or )|(?<=\b[bcd] vs ))a$"
    r"|(?:(?<=\bat )|(?<=\bin )|(?<=\bnear )|(?<=\bis )|(?<=\bof )|(?<=\bfor ))"
    r"a(?=$| (?:and|or|now|right now|currently|in|over|during)\b| (?:busy|busier|congested)(?:$| (?:now|than|or|and)\b)))"
)
_NUMBERS = {w: i for i, w in enumerate(
    "one two three four five six seven eight nine ten".split(), start=1)}

_TOPICS = {
    "last_alerts": {"alert", "alerts", "jam", "jams", "congestion", "congested", "warning", "warnings"},
    "busiest_junction": {"busiest", "worst", "quietest", "calmest", "emptiest"},
    "average_wait": {"wait", "waits", "waiting", "delay", "delays"},
    "emergency_now": {"emergency", "ambulance", "ambulances", "police", "firetruck", "firetrucks"},
    "controller": {"control", "controls", "controlling", "controller", "controlled", "mode", "ai", "ddqn", "dqn"},
    "summary": {"summary", "summarize", "summarise", "recap", "report", "overview"},
    "traffic_now": {"traffic", "busy", "busier", "situation", "status", "speed", "condition", "conditions"},
}
_LOWEST = {"least", "fewest", "lowest", "shortest", "quietest", "calmest", "emptiest"}
_SUPERLATIVES = _LOWEST | {"most", "worst", "busiest", "highest", "longest"}
_VEHICLES = {
    "car": {"car", "cars"},
    "motorcycle": {"motorcycle", "motorcycles", "motorbike", "motorbikes", "bike", "bikes"},
    "bus": {"bus", "buses"},
    None: {"vehicle", "vehicles"},
}
_FILLER = set(
    "a an the of at in on for to me my us we i it its this that these there is are be been was were has have "
    "what whats which who whos where how hows many much do does can could you please show tell give get see check "
    "list want need know now right currently current present moment live latest last recent recently past "
    "any some all or with number count total average avg mean long time junction junctions hello hi hey ok "
    "intersection intersections road roads light lights signal signals system running run".split()
)
_VOCABULARY = set().union(_FILLER, _NUMBERS, _SUPERLATIVES, *_TOPICS.values(), *_VEHICLES.values())
# Real words that are close to a known word. They must stay unknown.
_NOT_TYPOS = set(
    "times timed timer cards carts cares carbs county flour lives liver model modem monument movement pasta means "
    "policies president prevent station statues wanting warming warring wasting wearing writing witch width "
    "interaction interactions reporter repot contested convictions conditional conditioner conditioning cognition "
    "emergence".split()
)

_ABOUT_TRAFFIC = re.compile(
    r"\b(traffic|jams?|congest\w*|bus(y|ier|iest)|wait\w*|delays?|vehicles?|cars?|buses|junctions?|"
    r"intersections?|roads?|alerts?|lights?|emergency|ambulances?|square|plaza|gateway|crossing)\b"
)
_FUTURE = re.compile(
    r"\b(predict\w*|forecast\w*|tomorrow|tonight|later|in the future|will|gonna|going to (be|get|become|happen)|"
    r"(next|coming) (\w+ )?(minutes?|mins?|hours?|days?|weeks?|morning|evening)|(in|after) (\d+|an?|one|two|three) "
    r"(minutes?|mins?|hours?))\b"
)
# Known words in a question about the future, next to _VOCABULARY.
_FUTURE_WORDS = set(
    "will be get become happen going gonna predict predicted prediction predictions forecast forecasts future tomorrow "
    "tonight today later soon next coming after expect expected minute minutes min mins hour hours day days week weeks "
    "morning afternoon evening half few couple more less better worse bad heavy heavier quiet still again "
    "think".split()
)
# The estimate is about density only. It says nothing about who controls the lights or where an ambulance will be.
_NOT_ESTIMATED = _TOPICS["controller"] | _TOPICS["emergency_now"] | {"light", "lights", "signal", "signals"}
# "will you show me" is a polite request, not a question about the future.
_POLITE = re.compile(r"\bwill you (?=(please )?(show|tell|give|check|list|get)\b)")
_ORDER = re.compile(
    r"(^|\b(and|then|also|but|please)\s+)((please|now|ok|okay|hey|can you|could you|would you|will you|"
    r"i want (you )?to|i need (you )?to|you should|you must)\s+)*"
    r"((change|turn|switch|set|add|remove|inject|extend|reduce|increase|decrease|stop|start|hold|force|disable|"
    r"enable|activate|deactivate|reset|resolve|clear|delete|control(?! (mode|of|status)\b))\b.*"
    r"\b(lights?|signals?|green|red|yellow|"
    r"mode|controller|ai|ddqn|dqn|rules?|cars?|vehicles?|bus|buses|motorcycles?|alerts?|jams?|traffic|limits?|"
    r"thresholds?|junctions?|settings?|priority)\b"
    r"|(make|keep|(give|let)(?! me\b))\b.*\b(green|red|yellow|longer|shorter|faster|priority)\b)"
)
_HELP = {
    "help", "hi", "hello", "hey", "salam", "what can you do", "what can i ask", "what can you answer",
    "who are you", "thanks", "thank you",
}
_MINUTES = re.compile(
    r"\b(?:(\d{1,4}) ?|(half) (?:an? )?|(an?|" + "|".join(_NUMBERS) + r") )?(minutes?|mins?|hours?|hrs?)\b"
)
_NEXT_PART = re.compile(r"\b(?:and|also|then|than|plus|vs|versus)\b")
_NOW = {"now", "currently", "current", "moment"}


def _normalise(question: str) -> str:
    text = question.lower().replace("'", "").replace("\u2019", "")
    text = re.sub(r"[?!.,;]+\s+(?=\w)", " and ", text)  # a comma can separate two questions
    text = " ".join(re.sub(r"[^\w]+", " ", text).split())
    text = re.sub(r"\b(and|also|then)( (and|also|then))+\b", r"\1", text)
    return re.sub(r"\bfire (truck|brigade|engine)s?\b", "firetruck", text)


def _fix_typo(word: str) -> str:
    if word in _VOCABULARY or word in _NOT_TYPOS or len(word) < 5 or not word.isalpha():
        return word
    # The first letter must be right, so "flight" does not become "light".
    known = [w for w in _VOCABULARY if w[0] == word[0]]
    close = difflib.get_close_matches(word, known, n=1, cutoff=0.85)
    return close[0] if close else word


def _take_period(text: str) -> Optional[tuple[str, Optional[int]]]:
    """Cut a period such as "last 15 minutes" out of the text. None when it is not clear."""
    spans = list(_MINUTES.finditer(text))
    if not spans:
        return text, None
    digits, half, word, unit = spans[0].groups()
    if len(spans) > 1 or (not (digits or half or word) and unit.endswith("s")):
        return None  # "how many minutes" is not a period
    amount = int(digits) if digits else _NUMBERS.get(word, 1)
    minutes = 30 if half else amount * 60 if unit.startswith("h") else amount
    return f"{text[:spans[0].start()]} {text[spans[0].end():]}", minutes


def _take_junctions(text: str) -> tuple[str, List[str]]:
    junctions = []
    for junction_id, pattern in _JUNCTION_PATTERNS.items():
        text, found = re.subn(rf"\b({pattern})\b", " ", text)
        if found:
            junctions.append(junction_id)
    return text, junctions


def _topic(words: set, typed: bool, has_period: bool) -> Optional[List[str]]:
    """The intents of one part of a question. Empty when it has none, None when it is not clear."""
    topics = [name for name, keys in _TOPICS.items() if words & keys]
    if "summary" in topics:
        return ["summary"]
    if words & _SUPERLATIVES:
        # The answers can compare junctions only by vehicles, by wait and by alerts that are active now.
        if {"emergency_now", "controller"} & set(topics) or "speed" in words or typed:
            return None
        if "average_wait" in topics:
            return None if has_period or words & {"vehicle", "vehicles"} else ["average_wait"]
        if words & {"alert", "alerts", "jams", "warning", "warnings"}:
            return None if has_period or words & _LOWEST or "worst" in words else ["last_alerts"]
        if topics or words & {"vehicle", "vehicles"}:
            return None if has_period and words & _LOWEST else ["busiest_junction"]
        return None
    counted = {"how", "many"} <= words or words & {"number", "count", "total"}
    if counted and (typed or words & {"vehicle", "vehicles"}) and not {"last_alerts", "emergency_now"} & set(topics):
        if "average_wait" in topics:
            if words & {"average", "avg", "mean", "time"}:
                return None
            topics.remove("average_wait")  # "how many cars are waiting": the count also tells how many wait
        topics.append("vehicle_count")
    return [t for t in topics if t != "traffic_now"] or topics


def _match_future(text: str) -> Optional[List[UnderstoodItem]]:
    """The estimate is always for 2 minutes from now, for one junction or for all four."""
    rest, places = _take_junctions(_LETTER_A.sub("junction a", text))
    words = {w if w in _FUTURE_WORDS else _fix_typo(w) for w in rest.split() if not w.isdecimal()}
    if words & _NOT_ESTIMATED or not words <= _VOCABULARY | _FUTURE_WORDS:
        return None
    return [UnderstoodItem(intent="prediction", junction_id=places[0] if len(places) == 1 else None)]


def match_locally(question: str) -> Optional[List[UnderstoodItem]]:
    """Understand a common question without the AI service, or return None."""
    if re.search(r"\bd\.c\b", question.lower()):
        return None  # the city, not junctions D and C
    text = _normalise(question)
    if text in _HELP:
        return [UnderstoodItem(intent="help")]
    if _ORDER.search(text):
        return [UnderstoodItem(intent="change_request")]
    text = _POLITE.sub("", text)
    if _FUTURE.search(text) and _ABOUT_TRAFFIC.search(text):
        return _match_future(text)

    text = " ".join(_fix_typo(w) for w in text.split())
    # In these phrases the first word is not a question of its own.
    text = re.sub(r"\btraffic (?=(jam|light|signal|alert|warning|congestion|control|delay|wait|summary|report))", "", text)
    text = re.sub(r"\bmost (?=recent|current)", "", re.sub(r"\b(wait|waiting|delay) times\b", r"\1 time", text))
    taken = _take_period(text)
    if taken is None:
        return None
    text, minutes = taken

    # Each part has its own topics and junctions: "how is traffic at A and who controls the lights".
    text = _LETTER_A.sub("junction a", " ".join(text.split()))
    all_places: List[str] = []
    parts: List[tuple[List[str], List[str], set, Optional[str], Optional[int]]] = []
    waiting_places: List[str] = []
    for part in _NEXT_PART.split(text):
        rest, places = _take_junctions(part)
        all_places += places
        words = rest.split()
        counts = [int(w) if w.isdecimal() else _NUMBERS[w] for w in words if w.isdecimal() or w in _NUMBERS]
        present = set(words)
        kinds = [kind for kind, keys in _VEHICLES.items() if present & keys]
        if any(w not in _VOCABULARY and not w.isdecimal() for w in words) or len(counts) > 1 or len(kinds) > 1:
            return None
        if minutes is None and present & {"was", "were"}:
            return None  # a question about the past without a clear time
        kind = kinds[0] if kinds else None
        topics = _topic(present, kind is not None, minutes is not None)
        if topics is None or (counts and topics != ["last_alerts"]):
            return None
        if not topics:
            if kinds:
                return None  # "how many cars and buses"
            # Only a place, as in "traffic at A and B": it belongs to the part before it.
            (parts[-1][1] if parts else waiting_places).extend(places)
            continue
        parts.append((topics, waiting_places + places, present, kind, counts[0] if counts else None))
        waiting_places = []

    items: List[UnderstoodItem] = []
    if not parts and (all_places or minutes is not None):
        parts = [(["traffic_now"] if minutes is None else ["summary"], all_places, set(), None, None)]
    for topics, own_places, present, kind, count in parts:
        # "how is traffic now and summary of the last hour": the period is not for the first part.
        period = None if len(parts) > 1 and present & _NOW else minutes
        for topic in topics:
            if topic == "vehicle_count" and kind and period is not None:
                return None  # past numbers are not stored for each type
            places = list(dict.fromkeys(own_places or all_places))
            plain_count = topic == "vehicle_count" and kind is None and not present & _TOPICS["average_wait"]
            if places and (topic == "traffic_now" or plain_count):
                topic = "junction_status"
            for place in places or [None]:
                item = UnderstoodItem(
                    intent=topic, junction_id=place, minutes=period, count=count,
                    vehicle_type=kind if topic == "vehicle_count" else None,
                )
                if item not in items:
                    items.append(item)
    return items if 1 <= len(items) <= MAX_REQUESTS else None
