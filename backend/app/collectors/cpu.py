from dataclasses import dataclass
from time import monotonic

import psutil

from .sample import RateStatus, Sample, read_sample


@dataclass(frozen=True)
class CpuStats:
    monotonic_seconds: float
    busy_seconds: float
    idle_seconds: float
    usage_percent: float | None
    status: RateStatus


def collect_cpu(previous: Sample[CpuStats] | None = None) -> Sample[CpuStats]:
    """Measure aggregate use as a percentage of all logical CPUs combined."""

    def read() -> CpuStats:
        times = psutil.cpu_times()
        now = monotonic()
        # Linux already includes guest time in user and nice. I/O wait is idle.
        busy = (
            times.user
            + times.nice
            + times.system
            + times.irq
            + times.softirq
            + times.steal
        )
        idle = times.idle + times.iowait
        baseline = previous.value if previous else None
        if baseline is None:
            return CpuStats(now, busy, idle, None, "warming_up")

        active_delta = busy - baseline.busy_seconds
        idle_delta = idle - baseline.idle_seconds
        total_delta = active_delta + idle_delta
        if active_delta < 0 or idle_delta < 0:
            return CpuStats(now, busy, idle, None, "counter_reset")
        if now <= baseline.monotonic_seconds or total_delta == 0:
            return CpuStats(now, busy, idle, None, "invalid_interval")

        return CpuStats(now, busy, idle, 100 * (active_delta / total_delta), "ok")

    return read_sample(read)
