from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.collectors.sample import RateStatus

type Bytes = Annotated[int, Field(ge=0)]
type Rate = Annotated[float, Field(ge=0)]


class Response(BaseModel):
    model_config = ConfigDict(from_attributes=True, strict=True, allow_inf_nan=False)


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
    cpu: Reading[Cpu] | Failure
    memory: Memory
    disk: Reading[Disk] | Failure
    network: Reading[Network] | Failure


class Health(Response):
    status: Literal["ok"] = "ok"
