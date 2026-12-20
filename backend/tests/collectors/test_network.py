from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.collectors import network


def counters(received, sent):
    return SimpleNamespace(bytes_recv=received, bytes_sent=sent)


def test_interface_lifecycle(monkeypatch):
    readings = Mock(
        side_effect=[
            {"a": counters(100, 50), "b": counters(10, 20)},
            {"a": counters(110, 56), "c": counters(50, 20)},
            {"a": counters(110, 56), "b": counters(30, 40)},
        ]
    )
    monkeypatch.setattr(network.psutil, "net_io_counters", readings)
    monkeypatch.setattr(network, "monotonic", Mock(side_effect=[1, 3, 4]))

    first = network.collect_network()
    readings.assert_called_once_with(pernic=True, nowrap=False)
    assert first.value.interfaces["a"] == network.InterfaceStats(
        100, 50, None, None, "warming_up"
    )
    second = network.collect_network(first)
    assert set(second.value.interfaces) == {"a", "c"}
    assert second.value.interfaces["a"] == network.InterfaceStats(110, 56, 5, 3, "ok")
    assert second.value.interfaces["c"].status == "warming_up"
    third = network.collect_network(second)
    assert third.value.interfaces["a"] == network.InterfaceStats(110, 56, 0, 0, "ok")
    assert third.value.interfaces["b"].status == "warming_up"


@pytest.mark.parametrize(
    ("received", "sent", "elapsed", "status"),
    [
        (9, 30, 1, "counter_reset"),
        (20, 19, 1, "counter_reset"),
        (20, 30, 0, "invalid_interval"),
        (20, 30, -1, "invalid_interval"),
    ],
)
def test_bad_interval_recovers_on_next_read(
    monkeypatch, received, sent, elapsed, status
):
    readings = [
        {"a": counters(10, 20)},
        {"a": counters(received, sent)},
        {"a": counters(received + 2, sent + 4)},
    ]
    monkeypatch.setattr(network.psutil, "net_io_counters", Mock(side_effect=readings))
    monkeypatch.setattr(
        network, "monotonic", Mock(side_effect=[10, 10 + elapsed, 12 + elapsed])
    )
    first = network.collect_network()
    second = network.collect_network(first)
    assert second.value.interfaces["a"] == network.InterfaceStats(
        received, sent, None, None, status
    )
    recovered = network.collect_network(second).value.interfaces["a"]
    assert recovered.status == "ok"
    assert recovered.received_bytes_per_second == 1
    assert recovered.sent_bytes_per_second == 2


def test_recovery_after_source_failure(monkeypatch):
    readings = [PermissionError(), {"a": counters(5, 10)}, {}]
    monkeypatch.setattr(network.psutil, "net_io_counters", Mock(side_effect=readings))
    failed = network.collect_network()
    recovered = network.collect_network(failed)
    assert recovered.value.interfaces["a"].status == "warming_up"
    assert network.collect_network(recovered).value.interfaces == {}
