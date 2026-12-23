import json
from datetime import UTC, datetime, timedelta
from subprocess import TimeoutExpired
from unittest.mock import Mock

import pytest

from app.collectors import hardware, uptime
from app.schemas.details import Processor

BOOT = datetime(2026, 1, 1, 9, 0, tzinfo=UTC)


def sync(monkeypatch, kind=uptime.SYNC, seconds=30):
    result = Mock(
        stdout=json.dumps(
            {
                "MESSAGE_ID": kind,
                "__REALTIME_TIMESTAMP": str(
                    int((BOOT.timestamp() + seconds) * 1_000_000)
                ),
                "__MONOTONIC_TIMESTAMP": str(seconds * 1_000_000),
            }
        )
    )
    run = Mock(return_value=result)
    monkeypatch.setattr(uptime, "run", run)
    return run


def test_pre_sleep_sync_corrects_excess_sleep_and_counts_real_sleep(monkeypatch):
    sync(monkeypatch)
    assert uptime.early_boot() == BOOT
    now = BOOT + timedelta(hours=5)
    assert uptime.estimate("28800 0", 7200, now, BOOT) == (18000, BOOT, "timesync")


@pytest.mark.parametrize("event", [uptime.SLEEP, uptime.WAKE])
def test_sleep_before_sync_uses_kernel(monkeypatch, event):
    sync(monkeypatch, event)
    assert uptime.early_boot() is None


def test_optional_probe_rejects_late_or_broken_data(monkeypatch):
    run = sync(monkeypatch, seconds=601)
    assert uptime.early_boot() is None
    run.return_value.stdout = b"invalid"
    assert uptime.early_boot() is None
    for error in [PermissionError(), TimeoutExpired("journalctl", 0.15)]:
        run.side_effect = error
        assert uptime.early_boot() is None


@pytest.mark.parametrize("elapsed", [100, 11000, -1])
def test_implausible_wall_clock_keeps_kernel_time(elapsed):
    now = BOOT + timedelta(seconds=elapsed)
    assert uptime.estimate("10000 0", 5000, now, BOOT) == (
        10000,
        now - timedelta(seconds=10000),
        "kernel",
    )


@pytest.mark.parametrize("raw", [None, "", "-1", "nan", "bad"])
def test_missing_uptime_is_not_zero(raw):
    assert uptime.estimate(raw, 0, BOOT, None) == (None, None, None)


def test_cached_reference_stays_private_and_survives_refresh(monkeypatch):
    run = sync(monkeypatch)
    monkeypatch.setattr(
        hardware, "datetime", Mock(now=lambda tz: BOOT + timedelta(hours=5))
    )
    monkeypatch.setattr(hardware, "monotonic", Mock(side_effect=[7200, 7240]))
    hardware.PROC.mkdir()
    (hardware.PROC / "uptime").write_text("28800 0")
    first = hardware.collect_cores()
    sample = hardware.collect_cores(first)
    run.assert_called_once()
    data = Processor.model_validate(sample.value).model_dump(mode="json")
    assert data["booted_at"] == "2026-01-01T09:00:00Z"
    assert data["uptime_seconds"] == 18000
    assert "anchor" not in data
