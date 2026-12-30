from typing import Annotated, Literal

from pydantic import AwareDatetime, Field

from app.collectors.sample import RateStatus

from .base import Bytes, Rate, Response
from .details import Battery, Drives, Graphics, Module, Processes, Processor, Sensor


class Reading[T](Response):
    measured_at: AwareDatetime
    value: T
    error: None


class Failure(Response):
    measured_at: AwareDatetime
    value: None
    error: Literal["access_denied", "unavailable"]


class Cpu(Response):
    busy_seconds: Rate
    idle_seconds: Rate
    usage_percent: Annotated[float, Field(ge=0, le=100)] | None
    status: RateStatus


class Capacity(Response):
    total_bytes: Bytes
    available_bytes: Bytes


class Disk(Capacity):
    used_bytes: Bytes


class Interface(Response):
    connected: bool | None = None
    wireless: bool = False
    speed_bits_per_second: Bytes | None
    model: str | None
    received_bytes: Bytes
    sent_bytes: Bytes
    received_bytes_per_second: Rate | None
    sent_bytes_per_second: Rate | None
    status: RateStatus


class Network(Response):
    interfaces: dict[str, Interface]


class Memory(Response):
    ram: Reading[Capacity] | Failure
    swap: Reading[Capacity] | Failure


class Metrics(Response):
    vulkan_heap_bytes: Reading[Bytes] | Failure
    modules: Reading[list[Module]] | Failure
    processor: Reading[Processor] | Failure
    drives: Reading[Drives] | Failure
    gpu: Reading[Graphics] | Failure
    batteries: Reading[list[Battery]] | Failure
    sensors: Reading[list[Sensor]] | Failure
    processes: Reading[Processes] | Failure
    cpu: Reading[Cpu] | Failure
    memory: Memory
    disk: Reading[Disk] | Failure
    network: Reading[Network] | Failure


class Health(Response):
    status: Literal["ok"] = "ok"
