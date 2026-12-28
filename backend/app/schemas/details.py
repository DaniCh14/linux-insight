from typing import Literal

from pydantic import AwareDatetime, Field, PositiveInt

from app.collectors.sample import RateStatus

from .base import Bytes, Rate, Response


class Core(Response):
    name: str
    usage_percent: Rate | None
    frequency_mhz: Rate | None
    kind: Literal["P", "E"] | None = None
    siblings: str | None = None
    max_mhz: Rate | None = None
    policy_cpus: str | None


class Processor(Response):
    model: str | None
    uptime_seconds: Rate | None
    booted_at: AwareDatetime | None
    uptime_source: Literal["timesync", "kernel"] | None
    physical_cores: PositiveInt | None
    cores: list[Core]


class Battery(Response):
    name: str
    charge_percent: Rate | None
    health_percent: Rate | None


class Sensor(Response):
    name: str
    unit: Literal["°C", "RPM"]
    value: float | None


class Drive(Response):
    capacity_bytes: Bytes | None = None
    model: str | None
    read_bps: Rate | None
    write_bps: Rate | None
    status: RateStatus


class Drives(Response):
    devices: dict[str, Drive]


class GPU(Response):
    app_engine_percent: dict[str, dict[str, Rate]] = Field(
        default_factory=dict, exclude=True
    )
    engine_percent: dict[str, Rate] = Field(default_factory=dict)
    integrated: bool
    model: str | None
    source: str
    usage_percent: Rate | None
    shared_bytes: Bytes | None
    resident_bytes: Bytes | None
    reserved_used_bytes: Bytes | None
    reserved_total_bytes: Bytes | None
    vram_used_bytes: Bytes | None
    vram_total_bytes: Bytes | None


class Graphics(Response):
    devices: dict[str, GPU]


class DesktopMatch(Response):
    pid: Bytes
    start: Bytes
    source: Literal["window", "media"]


class Process(Response):
    application: str | None
    executable: str | None
    name: str
    pid: Bytes
    start: Bytes
    owned: bool
    cpu_percent: Rate | None
    rss_bytes: Bytes


class Processes(Response):
    rows: list[Process]


class Module(Response):
    name: str
    kind: str | None
    size_bytes: Bytes
