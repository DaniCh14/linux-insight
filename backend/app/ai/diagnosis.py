import asyncio
import json
import re
from typing import Literal

import httpx2
from pydantic import BaseModel, ConfigDict, Field

from app.ai import gemini, preferences, privacy, provider
from app.ai.errors import OutputLimit
from app.ai.evidence import intent, read
from app.services.metrics import MetricsService

REFRESH = re.compile(
    r"(?:(?:și|si|dar|and|what about) )?(?:acum|now)|verific[ăa] din nou|check again",
    re.IGNORECASE,
)


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    model: str | None = Field(default=None, max_length=192)
    history: list[provider.Turn] = Field(default_factory=list, max_length=2)
    question: str = Field(min_length=1, max_length=400)


class Event(BaseModel):
    name: str
    outcome: Literal["ok", "cached", "unavailable", "invalid", "timeout", "interrupted"]
    evidence: str = ""


class Report(BaseModel):
    status: Literal[
        "disabled",
        "changed",
        "unconfigured",
        "sensitive",
        "busy",
        "budget",
        "failed",
        "output_limit",
        "rate_limited",
        "provider_busy",
        "timed_out",
        "partial",
        "ok",
    ]
    events: list[Event] = []
    answer: str | None = Field(default=None, max_length=8000)


def format_evidence(data: dict) -> str:
    def display(value):
        if isinstance(value, list):
            return ", ".join(map(str, value)) or "unavailable"
        if isinstance(value, bool):
            return "yes" if value else "no"
        return str(value)

    lines = []
    for source, fields in data.items():
        values = [
            f"{key.replace('_', ' ')}: {display(value)}"
            for key, value in fields.items()
        ]
        lines.append(" · ".join([source, *values]))
    return "\n".join(lines)


class Session:
    def __init__(
        self,
        service: MetricsService,
        topics: list[str],
        *,
        local: bool = False,
        question: str = "",
    ):
        self.local = local
        self.question = question if local else ""
        self.service = service
        self.topics = topics
        self.events: list[Event] = []
        self.cache: dict[str, dict] = {}
        self.lock = asyncio.Lock()
        self.exhausted = False
        self.requests = 0

    async def before_request(self, request):
        if self.requests >= 3:
            self.exhausted = True
            raise RuntimeError("request limit")
        self.requests += 1

    async def invoke(self, name: str, arguments: str) -> str:
        if len(self.events) >= 5:
            self.exhausted = True
            return "budget exhausted"
        if name not in self.topics:
            return "unknown tool"
        event = Event(name=name, outcome="interrupted")
        self.events.append(event)
        try:
            if len(arguments) > 64 or json.loads(arguments) != {}:
                event.outcome = "invalid"
            else:
                async with self.lock:
                    if name in self.cache:
                        event.outcome = "cached"
                    else:
                        async with asyncio.timeout(4):
                            data = await read(
                                self.service,
                                name,
                                local=self.local,
                                question=self.question,
                            )
                        if data:
                            self.cache[name] = data
                        event.outcome = "ok" if data else "unavailable"
                    event.evidence = format_evidence(self.cache.get(name, {}))
        except json.JSONDecodeError:
            event.outcome = "invalid"
        except TimeoutError:
            event.outcome = "timeout"
        except Exception:  # noqa: BLE001 - never expose source or provider errors
            event.outcome = "unavailable"
        return event.evidence or event.outcome


async def diagnose(service: MetricsService, question: Question, emit=None) -> Report:
    try:
        settings = await asyncio.to_thread(preferences.load)
    except (OSError, ValueError):
        return Report(status="unconfigured")
    if not settings.enabled:
        return Report(status="disabled")
    if (
        question.model is not None or settings.model in gemini.MODELS
    ) and question.model != settings.model:
        return Report(status="changed")
    if not privacy.safe(question.question):
        return Report(status="sensitive")
    history = [
        turn
        for turn in question.history
        if privacy.safe(turn.question) and privacy.safe(turn.answer.replace("\n", " "))
    ]
    local = settings.model not in gemini.MODELS
    lookup = question.question
    # Refresh the previous subject, even if a timestamp blocked the old answer.
    # Only the screened question selects tools. Never reuse old measurements.
    if local and REFRESH.fullmatch(lookup.strip(" ?!.")):
        for turn in reversed(question.history):
            if not privacy.safe(turn.question):
                break
            if REFRESH.fullmatch(turn.question.strip(" ?!.")):
                continue
            if intent(turn.question, on_device=True).topics:
                lookup = turn.question
                history = []
            break
    request = intent(lookup, on_device=local)
    topics = request.topics
    session = Session(service, topics, local=local, question=lookup)
    try:
        observations = {}
        for name in topics:
            outcome = await session.invoke(name, "{}")
            observations[name] = session.cache.get(name, outcome)
        answer = await provider.run(
            session.before_request,
            provider.messages(request, lookup, history, observations, local=local),
            settings.model,
            request.temperature,
            emit,
            settings.level,
        )
    except OutputLimit:
        return Report(status="output_limit", events=session.events)
    except httpx2.HTTPStatusError as exc:
        status = {429: "rate_limited", 503: "provider_busy"}.get(
            exc.response.status_code, "failed"
        )
        return Report(status=status, events=session.events)
    except (TimeoutError, httpx2.TimeoutException):
        return Report(status="timed_out", events=session.events)
    except provider.ConfigurationError:
        return Report(status="unconfigured", events=session.events)
    except Exception:  # noqa: BLE001 - never expose source or provider errors
        return Report(
            status="budget" if session.exhausted else "failed", events=session.events
        )
    status = "ok" if set(topics) == session.cache.keys() else "partial"
    if session.exhausted:
        status = "budget"
    return Report(status=status, events=session.events, answer=answer)
