from typing import Literal

from pydantic import AwareDatetime, ConfigDict, Field

from .base import Response

type Metric = Literal["cpu", "ram", "swap", "disk"]


class Rule(Response):
    model_config = ConfigDict(extra="forbid")
    threshold: float = Field(ge=0, le=100)
    duration: int = Field(ge=0, le=86400)
    cooldown: int = Field(ge=1, le=86400)


class Alert(Response):
    metric: Metric
    measured_at: AwareDatetime
    value: float


class Aggregate(Response):
    end_ms: int
    gap: bool
    cpu: float | None
    ram: float | None
    swap: float | None
    disk: float | None


class HistoryPage(Response):
    retention_days: int
    configured: bool
    rules: dict[Metric, Rule]
    alerts: list[Alert]
    available: bool
    rows: list[Aggregate]
    older: int | None
