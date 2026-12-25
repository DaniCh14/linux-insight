import asyncio
import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai import preferences, provider
from app.ai.evidence import intent, read
from app.services.metrics import MetricsService


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    model: str | None = Field(default=None, max_length=192)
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
        "unsupported",
        "busy",
        "budget",
        "failed",
        "partial",
        "ok",
    ]
    events: list[Event] = []
    answer: provider.Answer | None = None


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
    def __init__(self, service: MetricsService, topics: list[str]):
        self.service = service
        self.topics = topics
        self.events: list[Event] = []
        self.cache: dict[str, str] = {}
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
                            data = await read(self.service, name)
                        if data:
                            self.cache[name] = format_evidence(data)
                        event.outcome = "ok" if data else "unavailable"
                    event.evidence = self.cache.get(name, "")
        except json.JSONDecodeError:
            event.outcome = "invalid"
        except TimeoutError:
            event.outcome = "timeout"
        except Exception:  # noqa: BLE001 - never expose source or provider errors
            event.outcome = "unavailable"
        return event.evidence or event.outcome


async def diagnose(service: MetricsService, question: Question) -> Report:
    try:
        settings = await asyncio.to_thread(preferences.load)
    except (OSError, ValueError):
        return Report(status="unconfigured")
    if not settings.enabled:
        return Report(status="disabled")
    if question.model is not None and question.model != settings.model:
        return Report(status="changed")
    request = intent(question.question)
    topics = request.topics
    if not topics and not request.explanation:
        return Report(status="unsupported")
    session = Session(service, topics)
    try:
        async with asyncio.timeout(90):
            observations = []
            for name in topics:
                summary = await session.invoke(name, "{}")
                observations.append(f"{name}: {summary}")
            if not session.cache and not request.explanation:
                return Report(status="partial", events=session.events)
            answer = await provider.run(
                session.before_request,
                "\n".join([request.prompt, *observations]),
                settings.model,
                request.temperature,
            )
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
