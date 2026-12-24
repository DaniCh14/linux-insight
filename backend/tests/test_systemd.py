import json
import sys
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from app.api.main import CONTROL, LOGS, SERVICES, create_app
from app.services import systemd as sd

REQUEST = {"name": "cups.service", "action": "restart", "confirmed": True}
QUERY = {"start": 1000, "end": 2000}
IDENTITY = b"Id=cups.service\nLoadState=loaded\n"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr("app.api.main.dashboard_owner", lambda *_: True)
    monkeypatch.setattr(sd, "command", Mock(side_effect=AssertionError))
    return TestClient(
        create_app(),
        base_url="http://127.0.0.1:8000",
        client=("127.0.0.1", 50000),
        headers={"Origin": "http://127.0.0.1:5173", "Content-Type": "text/plain"},
    )


def post(client, path, body):
    return client.post(path, content=json.dumps(body)).json()


def test_guard(client, monkeypatch):
    for path in (CONTROL, LOGS, SERVICES):
        assert (
            client.post(path, headers={"Origin": "https://example.com"}).status_code
            == 403
        )
        assert client.post(path, content="x" * 1025).json()["status"] == "invalid"
    for patch in (
        {"action": "disable"},
        {"name": "--help"},
        {"confirmed": False},
        {"confirmed": 1},
        {"extra": True},
    ):
        assert post(client, CONTROL, REQUEST | patch)["status"] == "invalid"
    assert (
        post(client, CONTROL, REQUEST | {"name": "dbus.service"})["status"]
        == "protected"
    )
    monkeypatch.setattr("app.api.main.dashboard_owner", lambda *_: False)
    assert post(client, CONTROL, REQUEST)["status"] == "denied"
    assert post(client, LOGS, QUERY)["status"] == "denied"


@pytest.mark.parametrize("action", ["start", "stop", "restart"])
def test_action(client, action):
    sd.command.side_effect = [(IDENTITY, False), (b"", False)]
    assert post(client, CONTROL, REQUEST | {"action": action})["status"] == "ok"
    sd.command.assert_called_with(
        sd.SYSTEMCTL, "--system", "--no-pager", action, "cups.service", timeout=60
    )


def test_control_errors(client):
    sd.command.side_effect = [(b"Id=dbus.service\nLoadState=loaded", False)]
    assert post(client, CONTROL, REQUEST)["status"] == "protected"
    for error in ("auth_required", "denied", "failed", "timeout"):
        sd.command.side_effect = [(IDENTITY, False), sd.Failure(error)]
        assert post(client, CONTROL, REQUEST)["status"] == error
    with sd.CONTROL:
        assert post(client, CONTROL, REQUEST)["status"] == "busy"


def test_inventory(client):
    loaded = [
        {
            "unit": "dbus.service",
            "active": "active",
            "sub": "running",
            "description": "Bus",
            "load": "loaded",
        }
    ]
    files = [{"unit_file": "cups.service", "state": "disabled"}]
    sd.command.side_effect = [
        (json.dumps(rows).encode(), False) for rows in (loaded, files)
    ]
    result = post(client, SERVICES, {})
    cups, bus = result["units"]
    assert cups["control"] and cups["startup"] == "disabled"
    assert not bus["control"] and bus["state"] == "active"


def test_journal(client):
    for patch in (
        {"end": 0},
        {"end": 90000000},
        {"priority": 8},
        {"service": "*.service"},
    ):
        assert post(client, LOGS, QUERY | patch)["status"] == "invalid"
    entry = {
        "__REALTIME_TIMESTAMP": "1234000",
        "PRIORITY": "3",
        "MESSAGE": "Failed token=private",
        "_SYSTEMD_UNIT": "cups.service",
        "_HOSTNAME": "private",
    }
    sd.command.side_effect = [
        ((json.dumps(entry).encode() + b"\n") * 201, True),
        PermissionError(),
    ]
    result = post(client, LOGS, QUERY | {"priority": 3, "service": "cups.service"})
    assert result["limited"] and result["truncated"] and len(result["entries"]) == 200
    assert result["entries"][0] == {
        "summary": "Operation failed",
        "at": 1234,
        "priority": 3,
        "service": "cups.service",
    }
    assert "private" not in str(result)
    assert sd.command.call_args.args[-2:] == ("--unit=cups.service", "--priority=3..3")
    assert post(client, LOGS, QUERY)["status"] == "denied"


@pytest.mark.parametrize(
    ("script", "status"),
    [
        ("import time;time.sleep(3)", "timeout"),
        ("print('x'*1100000)", "too_large"),
        ("import sys;sys.exit('Interactive authentication required')", "auth_required"),
        ("import sys;sys.exit('Permission denied')", "denied"),
    ],
)
def test_limits(script, status):
    with pytest.raises(sd.Failure, match=status):
        sd.command(sys.executable, "-c", script, timeout=0.5)


def test_service_detail(client, monkeypatch):
    monkeypatch.setattr(sd.time, "monotonic_ns", lambda: 15_000_000_000)
    sd.command.side_effect = [
        (
            IDENTITY
            + b"MainPID=42\nMemoryCurrent=0\nActiveEnterTimestampMonotonic=2200000\nActiveState=active\nFragmentPath=/usr/lib/systemd/system/cups.service\nUnitFilePreset=enabled\nType=notify\nEnvironment=private",
            False,
        )
    ]
    result = post(client, SERVICES, {"name": "cups.service"})
    assert result["detail"] == {
        "pid": 42,
        "memory_bytes": 0,
        "uptime_seconds": 12,
        "fragment": "/usr/lib/systemd/system/cups.service",
        "preset": "enabled",
        "service_type": "notify",
        "startup": None,
        "state": "active",
    }
    assert sd.command.call_args.args[-2:] == ("--", "cups.service")
    assert "private" not in str(result)


def test_missing_service_fields(client):
    for name in ("*.service", "../cups.service", "--help"):
        assert post(client, SERVICES, {"name": name})["status"] == "invalid"
    sd.command.side_effect = [
        (
            IDENTITY
            + b"MainPID=0\nActiveState=inactive\nMemoryCurrent=18446744073709551615\nActiveEnterTimestampMonotonic=1",
            False,
        ),
        (b"Id=other.service", False),
    ]
    detail = post(client, SERVICES, {"name": "cups.service"})["detail"]
    assert detail["pid"] is detail["memory_bytes"] is detail["uptime_seconds"] is None
    assert post(client, SERVICES, {"name": "cups.service"})["status"] == "unavailable"
