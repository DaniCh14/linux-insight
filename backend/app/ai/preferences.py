"""Per-user AI preferences, independent of the sampler and history database."""

import asyncio
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

import httpx2
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    ValidationError,
    model_validator,
)

from app.ai import gemini, provider

PROVIDER_ERRORS = (
    httpx2.HTTPError,
    TimeoutError,
    KeyError,
    ValueError,
    TypeError,
    AttributeError,
)


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool
    model: str = Field(max_length=192)
    reasoning: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def supported_levels(self):
        for model, level in self.reasoning.items():
            if level not in gemini.LEVELS.get(model, ()):
                raise ValueError("invalid reasoning level")
        return self

    @property
    def level(self) -> str:
        return self.reasoning.get(self.model, "MINIMAL")


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["read", "refresh", "test", "enable", "select"]
    enabled: StrictBool | None = None
    level: str | None = None
    model: str | None = Field(default=None, max_length=192)

    @model_validator(mode="after")
    def consistent(self):
        if (self.action == "enable") != (self.enabled is not None) or (
            self.action == "select"
        ) != (self.model is not None):
            raise ValueError("invalid settings action")
        if self.level is not None and self.level not in gemini.LEVELS.get(
            self.model, ()
        ):
            raise ValueError("invalid reasoning level")
        if self.model not in (None, *gemini.MODELS) and not provider.valid_model(
            self.model
        ):
            raise ValueError("invalid model")
        return self


class State(Preferences):
    levels: tuple[str, ...] = ()
    models: list[str] = Field(default_factory=list, max_length=256 + len(gemini.MODELS))
    status: Literal[
        "off",
        "ready",
        "tested",
        "missing",
        "offline",
        "incompatible",
        "save_failed",
        "key_missing",
    ]


def path() -> Path:
    return (
        Path(os.getenv("XDG_CONFIG_HOME") or Path.home() / ".config")
        / "linux-insight"
        / "ollama.json"
    )


def load() -> Preferences:
    try:
        with path().open("rb") as source:
            return Preferences.model_validate_json(source.read(4097))
    except FileNotFoundError:
        model = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
        return Preferences(
            enabled=os.getenv("LINUX_INSIGHT_AI_ENABLED") == "true",
            model=model if provider.valid_model(model) else "",
        )


def save(settings: Preferences):
    target = path()
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(settings.model_dump_json(exclude_defaults=True).encode())
            file.close()
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)


async def update(command: Command) -> State:
    try:
        current = await asyncio.to_thread(load)
    except (OSError, ValidationError):
        return State(enabled=False, model="", status="save_failed")
    models = []

    def state(status):
        return State(
            **current.model_dump(),
            levels=gemini.LEVELS.get(current.model, ()),
            status=status,
            models=[*models, *gemini.MODELS],
        )

    try:
        if command.enabled is not None:
            changed = current.model_copy(update={"enabled": command.enabled})
            await asyncio.to_thread(save, changed)
            current = changed
        if not current.enabled and command.action in {"read", "enable"}:
            return state("off")
        selected = command.model or current.model
        cloud = selected in gemini.MODELS
        check = selected if not cloud and command.action in {"select", "test"} else None
        try:
            async with asyncio.timeout(7):
                models = await provider.models(check)
        except provider.ConfigurationError:
            if not cloud:
                return state("incompatible")
        except (*PROVIDER_ERRORS, OSError):
            if not cloud:
                return state("offline")
        if not cloud and selected not in models:
            return state("missing")
        if command.model is not None:
            reasoning = current.reasoning.copy()
            if command.level is not None:
                reasoning[selected] = command.level
            changed = Preferences(
                enabled=current.enabled, model=selected, reasoning=reasoning
            )
            await asyncio.to_thread(save, changed)
            current = changed
        if cloud:
            if not await asyncio.to_thread(gemini.api_key):
                return state("key_missing")
            if command.action == "test" and not await gemini.check(selected):
                return state("incompatible")
        return state("tested" if command.action == "test" else "ready")
    except PROVIDER_ERRORS:
        return state("offline")
    except OSError:
        return state("save_failed")
