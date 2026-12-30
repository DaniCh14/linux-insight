from dataclasses import dataclass, replace
from time import monotonic

import psutil

from .hardware import link, link_state, links
from .sample import RateStatus, Sample, read_sample


@dataclass(frozen=True)
class InterfaceStats:
    received_bytes: int
    sent_bytes: int
    received_bytes_per_second: float | None
    sent_bytes_per_second: float | None
    status: RateStatus
    model: str | None = None
    speed_bits_per_second: int | None = None
    connected: bool | None = None
    wireless: bool = False


@dataclass(frozen=True)
class NetworkStats:
    monotonic_seconds: float
    interfaces: dict[str, InterfaceStats]


def _interface_stats(
    received: int, sent: int, previous: InterfaceStats | None, elapsed: float
) -> InterfaceStats:
    if previous is None:
        return InterfaceStats(received, sent, None, None, "warming_up")
    if elapsed <= 0:
        return InterfaceStats(received, sent, None, None, "invalid_interval")

    received_delta = received - previous.received_bytes
    sent_delta = sent - previous.sent_bytes
    if received_delta < 0 or sent_delta < 0:
        return InterfaceStats(received, sent, None, None, "counter_reset")
    return InterfaceStats(
        received, sent, received_delta / elapsed, sent_delta / elapsed, "ok"
    )


def collect_network(
    previous: Sample[NetworkStats] | None = None,
) -> Sample[NetworkStats]:
    """Compute independent rates for interfaces present in the current reading."""

    def read() -> NetworkStats:
        # Keep raw counters so a reset is visible to the caller.
        counters = psutil.net_io_counters(pernic=True, nowrap=False)
        now = monotonic()
        baseline = previous.value if previous else None
        elapsed = now - baseline.monotonic_seconds if baseline else 0
        stats = links()
        interfaces = {
            name: _interface_stats(
                data.bytes_recv,
                data.bytes_sent,
                baseline.interfaces.get(name) if baseline else None,
                elapsed,
            )
            for name, data in counters.items()
        }
        for name, item in interfaces.items():
            model, speed = link(name, stats)
            interfaces[name] = replace(
                item, model=model, speed_bits_per_second=speed, **link_state(name)
            )
        return NetworkStats(now, interfaces)

    return read_sample(read)
