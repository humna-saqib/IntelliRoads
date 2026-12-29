"""
IntelliRoads - traffic assistant API. Read only.

A question becomes fixed intents (button, local word match or AI service), and the
server builds each answer from its own data. No text of the AI service is shown.
"""

from __future__ import annotations

import time
from collections import deque
from typing import Any, Deque, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field

from app.core.security import get_current_user
from app.services.chat_answers import ChatAnswers, place_name
from app.services.chat_intents import (
    JUNCTION_NAMES, MAX_ALERTS, MAX_MINUTES, MAX_QUESTION_LENGTH, READY_QUESTIONS,
    ChatParams, ChatRequest, DataIntent, UnderstoodItem, match_locally,
)
from app.services.chat_provider import ChatProvider
from app.utils.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/chat", tags=["chat"])

QUESTIONS_PER_MINUTE = 30  # for each user, buttons included
_asked: Dict[str, Deque[float]] = {}

REPLIES = {
    "prediction": "Prediction is not available yet. I can tell you about traffic now and in the last 2 hours.",
    "change_request": "I can only read traffic data. I cannot change lights, settings, alerts or vehicles.",
    "off_topic": "I can only answer questions about the traffic on this site. Please try one of these questions.",
    "help": "I can answer questions about live traffic. Please pick a question or type your own.",
    "unavailable": "Free questions are not available now. Please pick one of these questions.",
    "need_junction": "Which junction do you mean?",
}


class AskRequest(ChatParams):
    """Either a typed question, or the intent of a button with its parameters."""

    question: Optional[str] = None
    intent: Optional[DataIntent] = None
    minutes: Optional[int] = Field(default=None, ge=1, le=MAX_MINUTES)
    count: Optional[int] = Field(default=None, ge=1, le=MAX_ALERTS)


def get_provider(request: Request) -> ChatProvider:
    provider = getattr(request.app.state, "chat_provider", None)
    if provider is None:
        provider = request.app.state.chat_provider = ChatProvider.from_env()
    return provider


def _check_rate(user: str) -> None:
    now = time.time()
    times = _asked.setdefault(user, deque())
    while times and times[0] <= now - 60:
        times.popleft()
    if len(times) >= QUESTIONS_PER_MINUTE:
        raise HTTPException(
            status_code=429,
            detail="Too many questions. Please wait a minute.",
            headers={"Retry-After": str(int(times[0] + 60 - now) + 1)},
        )
    times.append(now)


@router.get("/options")
async def get_options(provider: ChatProvider = Depends(get_provider)) -> Dict[str, Any]:
    """The ready questions, the junctions to pick from, and whether the AI service can be used now."""
    return {
        "questions": [{**q, "needs_junction": q["intent"] == "junction_status"} for q in READY_QUESTIONS],
        "junctions": [{"id": j, "name": place_name(j)} for j in JUNCTION_NAMES],
        "free_questions": provider.available,
        "max_question_length": MAX_QUESTION_LENGTH,
    }


@router.post("/ask")
async def ask(
    body: AskRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
    provider: ChatProvider = Depends(get_provider),
) -> Dict[str, Any]:
    """Answer a ready question ("intent") or a typed one ("question")."""
    question = " ".join((body.question or "").split())
    if (body.intent is None) == (not question):
        raise HTTPException(status_code=422, detail="Send a question or an intent.")
    if len(question) > MAX_QUESTION_LENGTH:
        raise HTTPException(status_code=422, detail=f"Please use at most {MAX_QUESTION_LENGTH} characters.")
    _check_rate(user["username"])

    items: Optional[List[UnderstoodItem]]
    if body.intent is not None:
        source = "button"
        items = [UnderstoodItem(**body.model_dump(exclude={"question"}))]
    else:
        source, items = "words", match_locally(question)
        if items is None:
            source, items = "ai", await provider.understand(question)
    if items is None:
        return _result("unavailable", None, [])

    answers: List[Dict[str, Any]] = []
    status = "answered"
    builder = ChatAnswers(request.app.state.store, getattr(request.app.state, "db_logger", None))
    for item in items:
        if item.intent in REPLIES:
            status = item.intent
        elif item.intent == "junction_status" and item.junction_id is None:
            status = "need_junction"
        else:
            try:
                answers.append(await builder.answer(ChatRequest(**item.model_dump())))
            except Exception as error:  # noqa: BLE001 - a clear reply is better than a failed request
                logger.error(f"Chat answer {item.intent} failed: {type(error).__name__}.")
                raise HTTPException(status_code=503, detail="The data cannot be read now. Please try again.") from None
    return _result(status, source, answers)


def _result(status: str, source: Optional[str], answers: List[Dict[str, Any]]) -> Dict[str, Any]:
    texts = [a["text"] for a in answers]
    if status in REPLIES:
        texts.append(REPLIES[status])
    return {
        "status": status,
        "source": source,
        "reply": " ".join(texts),
        "answers": answers,
        "show_questions": status not in ("answered", "need_junction"),
    }
