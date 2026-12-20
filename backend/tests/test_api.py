from datetime import UTC, datetime
from types import SimpleNamespace

import psutil
import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.collectors import cpu, network
from app.collectors.disk import DiskUsage
from app.collectors.memory import Memory
from app.collectors.sample import Sample
from app.services import metrics

BASE = "http://127.0.0.1:8000"
METRICS = "/api/v1/metrics"
HEALTH = "/api/v1/health"


@pytest.fixture
def client():
    with TestClient(
        create_app(), base_url=BASE, raise_server_exceptions=False
    ) as client:
        yield client


def test_contract(client):
    assert client.get(HEALTH).json() == {"status": "ok"}
    spec = client.get("/openapi.json").json()
    paths = {HEALTH, METRICS} | {
        f"{METRICS}/{name}" for name in ("cpu", "memory", "network", "disk")
    }
    assert set(spec["paths"]) == paths
    for path in paths:
        response = spec["paths"][path]["get"]["responses"]["200"]
        schema = response["content"]["application/json"]["schema"]
        for model in schema.get("anyOf", [schema]):
            assert model["$ref"].split("/")[-1] in spec["components"]["schemas"]


def test_rates_across_routes(client, monkeypatch):
    times = iter([1, 3, 5])
    ticks = iter([(1, 1), (1, 3), (2, 4)])

    def cpu_times():
        user, idle = next(ticks)
        return SimpleNamespace(
            user=user, idle=idle, nice=0, system=0, irq=0, softirq=0, steal=0, iowait=0
        )

    packets = iter([10, 10, 16])
    clock = iter([1, 3, 5])
    monkeypatch.setattr(cpu, "monotonic", lambda: next(times))
    monkeypatch.setattr(network, "monotonic", lambda: next(clock))
    monkeypatch.setattr(psutil, "cpu_times", cpu_times)
    monkeypatch.setattr(
        psutil,
        "net_io_counters",
        lambda **kw: {"test": SimpleNamespace(bytes_recv=next(packets), bytes_sent=0)},
    )

    first = client.get(METRICS).json()
    assert first["cpu"]["value"]["status"] == "warming_up"
    assert first["cpu"]["value"]["usage_percent"] is None
    interface = first["network"]["value"]["interfaces"]["test"]
    assert interface["status"] == "warming_up"
    assert interface["received_bytes_per_second"] is None
    assert "monotonic_seconds" not in first["network"]["value"]

    processor = client.get(f"{METRICS}/cpu").json()["value"]
    assert processor["status"] == "ok" and processor["usage_percent"] == 0
    interface = client.get(f"{METRICS}/network").json()["value"]["interfaces"]["test"]
    assert interface["status"] == "ok" and interface["received_bytes_per_second"] == 0
    last = client.get(METRICS).json()
    assert last["cpu"]["value"]["usage_percent"] == 50
    assert (
        last["network"]["value"]["interfaces"]["test"]["received_bytes_per_second"] == 3
    )


def test_partial_results(client, monkeypatch):
    def denied():
        raise PermissionError("/private/path")

    monkeypatch.setattr(psutil, "virtual_memory", denied)
    monkeypatch.setattr(
        metrics,
        "collect_swap",
        lambda: Sample(datetime(2026, 1, 1, tzinfo=UTC), Memory(0, 0)),
    )
    monkeypatch.setattr(
        metrics,
        "collect_disk",
        lambda: Sample(datetime(2026, 1, 2, tzinfo=UTC), DiskUsage(100, 50, 45)),
    )
    response = client.get(METRICS)
    assert response.status_code == 200 and "/private" not in response.text
    data = response.json()
    for memory in (data["memory"], client.get(f"{METRICS}/memory").json()):
        assert memory["ram"]["error"] == "access_denied"
        assert memory["ram"]["value"] is None
        assert memory["swap"] == {
            "measured_at": "2026-01-01T00:00:00Z",
            "error": None,
            "value": {"total_bytes": 0, "available_bytes": 0},
        }
    assert data["disk"] == client.get(f"{METRICS}/disk").json()
    assert data["disk"]["measured_at"] == "2026-01-02T00:00:00Z"
    assert data["disk"]["value"]["available_bytes"] == 45


def test_invalid_output(client, monkeypatch):
    monkeypatch.setattr(
        metrics, "collect_disk", lambda: Sample(datetime.now(UTC), DiskUsage(-1, 0, 0))
    )
    response = client.get(f"{METRICS}/disk")
    assert response.status_code == 500
    assert response.json() == {"detail": "internal_error"}


@pytest.mark.parametrize(
    "headers",
    [
        {"Host": "example.org"},
        {"Host": "localhost:9000"},
        {"Origin": "null"},
        {"Origin": "https://example.org"},
        [("Origin", BASE), ("Origin", "https://example.org")],
    ],
)
def test_local_access(client, headers):
    assert client.get(METRICS, headers=headers).status_code == 403


def test_same_origin_and_no_parameters(client):
    assert client.get(HEALTH, headers={"Origin": BASE}).status_code == 200
    assert client.get(f"{METRICS}/disk?path=/tmp").status_code == 400
