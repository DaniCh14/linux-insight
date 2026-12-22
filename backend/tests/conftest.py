import pytest

from app.collectors import hardware


@pytest.fixture(autouse=True)
def synthetic(monkeypatch, tmp_path):
    monkeypatch.setattr(hardware, "SYS", tmp_path / "sys")
    monkeypatch.setattr(hardware, "PROC", tmp_path / "proc")
    monkeypatch.setattr(hardware.psutil, "disk_io_counters", lambda **kwargs: {})
    monkeypatch.setattr(hardware.psutil, "net_if_stats", dict)
