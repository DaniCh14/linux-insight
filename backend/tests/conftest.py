from unittest.mock import Mock

import pytest

from app.ai import gemini
from app.collectors import applications, hardware, media, uptime, vulkan


@pytest.fixture(autouse=True)
def synthetic(monkeypatch, tmp_path):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(gemini, "ENV_FILE", tmp_path / ".env")
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.delenv("LINUX_INSIGHT_ALERT_RULES", raising=False)
    monkeypatch.delenv("LINUX_INSIGHT_RETENTION_DAYS", raising=False)
    monkeypatch.setattr(
        vulkan,
        "run",
        Mock(side_effect=FileNotFoundError),
    )
    monkeypatch.setattr(uptime, "run", Mock(side_effect=FileNotFoundError))
    monkeypatch.setattr(media, "_bus", Mock(return_value=None))
    monkeypatch.setattr(applications, "DATA_DIRS", [tmp_path / "data"])
    monkeypatch.setattr(hardware, "SYS", tmp_path / "sys")
    monkeypatch.setattr(hardware, "PROC", tmp_path / "proc")
    monkeypatch.setattr(hardware.psutil, "disk_io_counters", lambda **kwargs: {})
    monkeypatch.setattr(hardware.psutil, "net_if_stats", dict)
