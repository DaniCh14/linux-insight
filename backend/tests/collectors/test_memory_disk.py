from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import Mock

import psutil
import pytest

from app.collectors.cpu import collect_cpu
from app.collectors.disk import DiskUsage, collect_disk
from app.collectors.memory import Memory, collect_memory, collect_swap
from app.collectors.network import collect_network


def test_available_ram_and_disabled_swap(monkeypatch):
    ram = SimpleNamespace(total=8192, available=3072, free=1024)
    monkeypatch.setattr(psutil, "virtual_memory", lambda: ram)
    monkeypatch.setattr(psutil, "swap_memory", lambda: SimpleNamespace(total=0, free=0))

    before = datetime.now(UTC)
    sample = collect_memory()
    assert before <= sample.measured_at <= datetime.now(UTC)
    assert sample.measured_at.tzinfo is UTC
    assert sample.error is None
    assert sample.value == Memory(8192, 3072)
    assert collect_swap().value == Memory(0, 0)


def test_swap_is_available_when_ram_is_inaccessible(monkeypatch):
    monkeypatch.setattr(
        psutil, "virtual_memory", Mock(side_effect=psutil.AccessDenied())
    )
    monkeypatch.setattr(
        psutil, "swap_memory", lambda: SimpleNamespace(total=1024, free=512)
    )
    assert collect_memory().error == "access_denied"
    assert collect_swap().value == Memory(1024, 512)


def test_disk_preserves_reserved_space(monkeypatch, tmp_path):
    usage = Mock(return_value=SimpleNamespace(total=1000, used=700, free=250))
    monkeypatch.setattr(psutil, "disk_usage", usage)
    assert collect_disk(tmp_path).value == DiskUsage(1000, 700, 250)
    usage.assert_called_once_with(tmp_path)


@pytest.mark.parametrize(
    ("source", "collect"),
    [
        ("cpu_times", collect_cpu),
        ("virtual_memory", collect_memory),
        ("swap_memory", collect_swap),
        ("disk_usage", collect_disk),
        ("net_io_counters", collect_network),
    ],
)
@pytest.mark.parametrize(
    ("failure", "reason"),
    [
        (PermissionError("private path"), "access_denied"),
        (FileNotFoundError(), "unavailable"),
    ],
)
def test_inaccessible_source(monkeypatch, source, collect, failure, reason):
    monkeypatch.setattr(psutil, source, Mock(side_effect=failure))
    sample = collect()
    assert sample.value is None
    assert sample.error == reason
