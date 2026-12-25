"""Per-user Ollama preferences, independent of the sampler and history database."""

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

from app.ai import provider


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool
    model: str = Field(max_length=192)


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["read", "refresh", "test", "enable", "select"]
    enabled: StrictBool | None = None
    model: str | None = Field(default=None, max_length=192)

    @model_validator(mode="after")
    def consistent(self):
        if (self.action == "enable") != (self.enabled is not None) or (
            self.action == "select"
        ) != (self.model is not None):
            raise ValueError("invalid settings action")
        if self.model is not None and not provider.valid_model(self.model):
            raise ValueError("invalid model")
        return self


class State(Preferences):
    models: list[str] = Field(default_factory=list, max_length=256)
    status: Literal[
        "off", "ready", "tested", "missing", "offline", "incompatible", "save_failed"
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
            file.write(settings.model_dump_json().encode())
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
        return State(**current.model_dump(), status=status, models=models)

    try:
        if command.enabled is not None:
            changed = Preferences(enabled=command.enabled, model=current.model)
            await asyncio.to_thread(save, changed)
            current = changed
        if not current.enabled and command.action in {"read", "enable"}:
            return state("off")
        selected = command.model or current.model
        async with asyncio.timeout(7):
            models = await provider.models(
                selected if command.action in {"select", "test"} else None
            )
        if selected not in models:
            return state("missing")
        if command.model is not None:
            changed = Preferences(enabled=current.enabled, model=selected)
            await asyncio.to_thread(save, changed)
            current = changed
        return state("tested" if command.action == "test" else "ready")
    except provider.ConfigurationError:
        return state("incompatible")
    except (
        httpx2.HTTPError,
        TimeoutError,
        KeyError,
        ValueError,
        TypeError,
        AttributeError,
    ):
        return state("offline")
    except OSError:
        return state("save_failed")
