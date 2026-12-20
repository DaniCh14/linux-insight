from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.collectors import cpu


def times(user, idle, iowait=0, guest=0):
    return SimpleNamespace(
        user=user,
        nice=1,
        system=2,
        idle=idle,
        iowait=iowait,
        irq=1,
        softirq=2,
        steal=1,
        guest=guest,
        guest_nice=0,
    )


def test_cpu_uses_total_cpu_time_and_counts_guest_once(monkeypatch):
    readings = [times(10, 20), times(12, 24, iowait=2, guest=1)]
    monkeypatch.setattr(cpu.psutil, "cpu_times", Mock(side_effect=readings))
    monkeypatch.setattr(cpu, "monotonic", Mock(side_effect=[1.0, 2.0]))
    first = cpu.collect_cpu()
    assert first.value.status == "warming_up"
    assert first.value.usage_percent is None
    second = cpu.collect_cpu(first)
    assert second.value.status == "ok"
    assert second.value.usage_percent == pytest.approx(25.0)


@pytest.mark.parametrize(
    ("current", "elapsed", "status", "expected"),
    [
        (times(10, 21), 1, "ok", 0.0),
        (times(11, 20), 1, "ok", 100.0),
        (times(10, 20), 1, "invalid_interval", None),
        (times(11, 21), 0, "invalid_interval", None),
        (times(11, 21), -1, "invalid_interval", None),
        (times(9, 22), 1, "counter_reset", None),
        (times(12, 19), 1, "counter_reset", None),
    ],
)
def test_cpu_interval(monkeypatch, current, elapsed, status, expected):
    monkeypatch.setattr(
        cpu.psutil, "cpu_times", Mock(side_effect=[times(10, 20), current])
    )
    monkeypatch.setattr(cpu, "monotonic", Mock(side_effect=[10, 10 + elapsed]))
    first = cpu.collect_cpu()
    result = cpu.collect_cpu(first).value
    assert result.status == status
    assert result.usage_percent == expected
