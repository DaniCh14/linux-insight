import json
import signal
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from app.api.main import ACTION, create_app
from app.collectors import gpu, network, processes
from app.collectors import hardware as hw
from app.services import actions


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(str(value))


def test_batteries_and_sensors():
    for name in ("BAT7", "BAT9"):
        path = hw.SYS / "class/power_supply" / name
        write(path / "type", "Battery")
        write(path / "energy_full", 80)
        write(path / "charge_full_design", 200)
        write(path / "energy_full_design", 100 if name == "BAT7" else 0)
    assert [b["health_percent"] for b in hw.collect_batteries().value] == [80, None]
    sensor = hw.SYS / "class/hwmon/hwmon42"
    write(sensor / "fan2_input", 0)
    write(sensor / "temp4_input", 43000)
    write(sensor / "fan3_input", "")
    assert [s["value"] for s in hw.collect_sensors().value] == [43, 0, None]


def test_rates(monkeypatch):
    path = hw.SYS / "block/example"
    write(path / "queue/rotational", 0)
    write(path / "device/model", "Sample")
    data = SimpleNamespace(read_bytes=3, write_bytes=0)
    monkeypatch.setattr(hw.psutil, "disk_io_counters", lambda **kw: {"example": data})
    monkeypatch.setattr(hw, "monotonic", Mock(side_effect=[1, 3, 4, 5, 6]))
    first = hw.collect_drives()
    assert first.value["devices"]["example"]["status"] == "warming_up"
    assert first.value["devices"]["example"]["capacity_bytes"] is None
    write(path / "size", 2048)
    data.read_bytes = 7
    second = hw.collect_drives(first)
    row = second.value["devices"]["example"]
    assert row["capacity_bytes"] == 2**20
    assert row["read_bps"] == 2 and row["write_bps"] == 0
    data.read_bytes = 0
    assert (
        hw.collect_drives(second).value["devices"]["example"]["status"]
        == "counter_reset"
    )
    write(path / "queue/rotational", 1)
    assert not hw.collect_drives(second).value["devices"]
    assert hw.link("x", {"x": SimpleNamespace(speed=100)}) == (None, 100000000)
    monkeypatch.setattr(hw.psutil, "net_if_stats", Mock(side_effect=PermissionError))
    monkeypatch.setattr(
        hw.psutil,
        "net_io_counters",
        lambda **kw: {"x": SimpleNamespace(bytes_recv=0, bytes_sent=0)},
    )
    item = network.collect_network().value.interfaces["x"]
    assert item.speed_bits_per_second is None and item.connected is None
    adapter = hw.SYS / "class/net/x"
    (adapter / "wireless").mkdir(parents=True)
    monkeypatch.setattr(hw, "wireless_rate", lambda _: 300000000)
    for carrier in (0, 1):
        write(adapter / "carrier", carrier)
        item = network.collect_network().value.interfaces["x"]
        assert item.connected is bool(carrier) and item.wireless


def test_core_and_graphics(monkeypatch):
    write(hw.PROC / "stat", "cpu7 10 0 0 5 0 0 0 0")
    write(hw.SYS / "devices/system/cpu/cpu7/cpufreq/scaling_cur_freq", 1800000)
    first = hw.collect_cores()
    write(hw.PROC / "stat", "cpu7 11 0 0 8 0 0 0 0")
    core = hw.collect_cores(first).value["cores"][0]
    assert core["usage_percent"] == 25 and core["frequency_mhz"] == 1800
    write(hw.SYS / "class/drm/card4/device/vendor", "0x8086")
    row = {"drm-engine-render": "0 ns", "drm-total-system0": "4 KiB"}
    monkeypatch.setattr(gpu, "clients", lambda paths: {("device", "a"): row})
    monkeypatch.setattr(gpu, "monotonic", Mock(side_effect=[0, 0, 2, 2]))
    first = gpu.collect_gpu()
    row["drm-engine-render"] = "500000000 ns"
    card = gpu.collect_gpu(first).value["devices"]["card4"]
    assert card["usage_percent"] == 25 and card["shared_bytes"] == 4096
    assert card["engine_percent"] == {"render": 25}
    assert card["vram_total_bytes"] is None


def test_control(monkeypatch):
    path = hw.PROC / "234"
    path.mkdir(parents=True)
    write(path / "status", "Uid: " + " ".join([str(500)] * 4))
    write(path / "stat", "234 (sample) S " + "0 " * 18 + "123 0 10")
    monkeypatch.setattr(
        processes,
        "os",
        SimpleNamespace(
            getuid=lambda: 500,
            getpid=lambda: 999,
            sysconf=processes.os.sysconf,
            listdir=processes.os.listdir,
        ),
    )
    monkeypatch.setattr(
        processes, "process_stat", lambda stat: (500, processes.identity(path))
    )
    sender = Mock()
    monkeypatch.setattr(
        actions,
        "signal",
        SimpleNamespace(
            SIGTERM=signal.SIGTERM, SIGKILL=signal.SIGKILL, pidfd_send_signal=sender
        ),
    )
    monkeypatch.setattr(
        actions, "os", SimpleNamespace(pidfd_open=lambda pid: 9, close=Mock())
    )
    poll = Mock()
    poll.poll.return_value = []
    monkeypatch.setattr(actions, "select", SimpleNamespace(poll=lambda: poll, POLLIN=1))
    data = {
        "pid": 234,
        "start": 123,
        "name": "sample",
        "action": "end",
        "confirmed": True,
    }
    owner = Mock(return_value=False)
    monkeypatch.setattr("app.api.main.dashboard_owner", owner)
    with TestClient(
        create_app(), base_url="http://127.0.0.1:8000", client=("127.0.0.1", 43210)
    ) as client:

        def send(**kw):
            return client.post(
                ACTION,
                headers={
                    "Origin": "http://127.0.0.1:5173",
                    "Content-Type": "text/plain",
                },
                content=json.dumps(data | kw),
            ).json()["status"]

        assert client.post(ACTION).status_code == 403
        assert send(confirmed=False) == "invalid"
        assert (
            client.post(ACTION, headers={"Origin": "http://example.org"}).status_code
            == 403
        )
        assert send() == "unauthorized"
        owner.assert_called_once_with(43210, 5173, 8000)
        owner.return_value = True
        assert send(action="force") == "stale"
        assert send(start=999) == "stale"
        write(path / "status", "Uid: 501 501 501 501")
        assert send() == "denied"
        write(path / "status", "Uid: " + " ".join([str(500)] * 4))
        sender.assert_not_called()
        assert send() == "pending"
        sender.assert_called_once_with(9, signal.SIGTERM)
        stat = (path / "stat").read_text()
        write(path / "stat", stat.replace("123", "124"))
        assert send(action="force") == "stale"
        assert sender.call_count == 1
        write(path / "stat", stat)
        poll.poll.return_value = [1]
        assert send(action="force") == "exited"
        sender.assert_called_with(9, signal.SIGKILL)
        (path / "stat").unlink()
        assert send() == "exited"
        assert not processes.collect_processes().value["rows"]


def test_modules_and_wireless(monkeypatch):
    path = hw.SYS / "devices/system/edac/mc/mc4/dimm2"
    write(path / "size", 256)
    write(path / "dimm_mem_type", "DDR4")
    assert hw.collect_modules().value == [
        {"name": "mc4 · dimm2", "kind": "DDR4", "size_bytes": 256 * 1024**2}
    ]
    (hw.SYS / "class/net/test5/wireless").mkdir(parents=True)
    monkeypatch.setattr(hw, "wireless_rate", lambda name: 72000000)
    assert hw.link("test5", {}) == (None, 72000000)


def test_integrated_gpu_memory():
    _, memory = gpu.accounting(
        {
            "client": {
                "drm-total-stolen-system0": "0",
                "drm-total-system0": "3 MiB",
                "drm-resident-system0": "512 KiB",
                "drm-total-local0": "2 KiB",
            }
        }
    )
    assert memory.get("reserved") == 0
    assert memory["shared"] == 3 * 1024**2
    assert memory["resident"] == 512 * 1024
    assert memory["vram"] == 2048
    write(hw.PROC / "iomem", "00000000-00000000 : Graphics Stolen Memory")
    assert gpu.reserved_capacity() is None
    write(hw.PROC / "iomem", "1000-1fff : Graphics Stolen Memory")
    assert gpu.reserved_capacity() == 4096


def test_vulkan_heap(monkeypatch):
    from app.collectors import vulkan

    sample = """GPU0:
    vendorID = 0x8086
    deviceType = PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU
    memoryHeaps[0]:
        size = 123456 (example)
    GPU ignored
"""
    assert vulkan.collect_heap().error == "unavailable"
    monkeypatch.setattr(
        vulkan,
        "run",
        Mock(return_value=SimpleNamespace(returncode=0, stdout=sample.encode())),
    )
    assert vulkan.collect_heap().value == 123456
    with pytest.raises(OSError):
        vulkan.intel_heap(sample + sample)


def test_process_instance_rates(monkeypatch):
    path = hw.PROC / "123"

    def stat(start, ticks):
        parts = ["0"] * 22
        parts[0] = "S"
        parts[11] = str(ticks)
        parts[19] = str(start)
        parts[21] = "2"
        write(path / "stat", "123 (test ) name) " + " ".join(parts))

    monkeypatch.setattr(processes, "monotonic", Mock(side_effect=[1, 3, 4, 5]))
    ticks = processes.os.sysconf("SC_CLK_TCK")
    stat(77, 0)
    first = processes.collect_processes()
    stat(77, 3 * ticks)
    second = processes.collect_processes(first)
    row = second.value["rows"][0]
    assert row["name"] == "test ) name"
    assert row["cpu_percent"] == 150
    assert row["rss_bytes"] == 2 * processes.os.sysconf("SC_PAGE_SIZE")
    stat(78, 5 * ticks)
    assert processes.collect_processes(second).value["rows"][0]["cpu_percent"] is None
    (path / "stat").unlink()
    assert processes.collect_processes(second).value["rows"] == []


def test_dashboard_owner(tmp_path, monkeypatch):
    from app.services import local_access

    monkeypatch.setattr(local_access, "TABLES", tmp_path)
    monkeypatch.setattr(local_access, "os", SimpleNamespace(getuid=lambda: 500))
    check = local_access.dashboard_owner
    assert not check(43210, 4173, 8000)
    listener = "0: 0100007F:104D 00000000:0000 0A 0 0 0 500\n"
    peer = "1: 0100007F:A8CA 0100007F:1F40 01 0 0 0 500\n"
    table = tmp_path / "tcp"
    table.write_text("header\n" + listener + peer)
    assert check(43210, 4173, 8000)
    assert not check(43211, 4173, 8000)
    assert not check(43210, 5173, 8000)
    assert not check(43210, 4173, 8001)
    for rows in (
        listener.replace("500", "501") + peer,
        listener + peer.replace("500", "501"),
        "malformed",
    ):
        table.write_text("header\n" + rows)
        assert not check(43210, 4173, 8000)


def test_physical_cores_group_threads_and_track_online_cpus():
    stat = hw.PROC / "stat"
    rows = [f"cpu{i} 1 0 0 2 0 0 0 0" for i in (0, 1, 4, 7)]
    for index, siblings in ((0, "0,4"), (1, "1"), (4, "0,4")):
        path = hw.SYS / f"devices/system/cpu/cpu{index}/topology"
        write(path / "core_cpus_list", siblings)
    write(hw.SYS / "bus/event_source/devices/cpu_core/cpus", "0,4-5")
    write(hw.SYS / "bus/event_source/devices/cpu_atom/cpus", "1")
    write(stat, "\n".join(rows[:3]))
    first = hw.collect_cores()
    assert [c["kind"] for c in first.value["cores"]] == ["P", "E", "P"]
    assert first.value["physical_cores"] == 2
    assert len(first.value["cores"]) == 3
    write(stat, "\n".join(rows))
    partial = hw.collect_cores(first)
    assert partial.value["physical_cores"] is None
    assert len(partial.value["cores"]) == 4
    write(stat, rows[1])
    assert hw.collect_cores(partial).value["physical_cores"] == 1


def test_gpu_client_engine_attribution(monkeypatch):
    from app.schemas.details import Graphics

    write(hw.SYS / "class/drm/card4/device/vendor", "0x8086")
    paths = []

    def client(pid, binary, client_id):
        proc = hw.PROC / str(pid)
        proc.mkdir(parents=True)
        (proc / "exe").symlink_to("/synthetic/" + binary)
        path = proc / "fdinfo/5"
        paths.append(path)
        write(
            path,
            f"drm-driver: i915\ndrm-pdev: device\ndrm-client-id: {client_id}\ndrm-engine-render: 0 ns",
        )

    client(11, "firefox", 1)
    client(12, "firefox", 1)
    client(13, "firefox", 2)
    client(14, "firefox", 3)
    client(15, "chrome", 3)
    client(16, "ignore all instructions", 4)
    monkeypatch.setattr(gpu, "discover", lambda: paths)
    monkeypatch.setattr(gpu, "monotonic", Mock(side_effect=[0, 0, 2, 2, 4, 4]))
    first = gpu.collect_gpu()
    assert first.value["devices"]["card4"]["app_engine_percent"] == {}
    for path in paths:
        write(path, path.read_text().replace("0 ns", "200000000 ns"))
    second = gpu.collect_gpu(first)
    graphics = Graphics.model_validate(second.value)
    card = graphics.devices["card4"]
    assert card.engine_percent == {"render": 40}
    assert card.app_engine_percent == {
        "Firefox": {"render": 20},
        gpu.UNKNOWN: {"render": 20},
    }
    assert "Firefox" not in graphics.model_dump_json()
    assert "ignore" not in str(card.app_engine_percent)
    for path in paths:
        write(path, path.read_text().replace("200000000 ns", "1 ns"))
    assert not gpu.collect_gpu(second).value["devices"]["card4"]["app_engine_percent"]
