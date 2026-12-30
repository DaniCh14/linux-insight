"""Read only public model labels and measured fields from Linux interfaces."""

import fcntl
import socket
import struct
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic

import psutil

from . import uptime
from .sample import read_sample

SYS = Path("/sys")
PROC = Path("/proc")


def text(path):
    try:
        return path.read_text(errors="replace").strip() or None
    except OSError:
        return None


def number(path):
    try:
        return int(text(path) or "")
    except ValueError:
        return None


def entries(path, pattern):
    try:
        return sorted(path.glob(pattern))
    except OSError:
        return []


def fields(path):
    return {
        key.strip(): value.strip()
        for line in (text(path) or "").splitlines()
        for key, sep, value in [line.partition(":")]
        if sep
    }


def collect_batteries():
    def read():
        result = []
        for path in entries(SYS / "class/power_supply", "*"):
            if text(path / "type") != "Battery":
                continue
            health = None
            for unit in ("energy", "charge"):
                full = number(path / f"{unit}_full")
                design = number(path / f"{unit}_full_design")
                if full is not None and full >= 0 and design and design > 0:
                    health = 100 * full / design
                    break
            result.append(
                {
                    "name": path.name,
                    "charge_percent": number(path / "capacity"),
                    "health_percent": health,
                }
            )
        return result

    return read_sample(read)


def collect_sensors():
    def read():
        result = []
        for path in entries(SYS / "class/hwmon", "hwmon*"):
            chip = text(path / "name") or path.name
            for kind, unit, scale in [("temp", "°C", 1000), ("fan", "RPM", 1)]:
                for source in entries(path, kind + "[0-9]*_input"):
                    key = source.name.removesuffix("_input")
                    label = text(path / f"{key}_label") or key
                    value = number(source)
                    result.append(
                        {
                            "name": f"{chip} · {label}",
                            "unit": unit,
                            "value": value / scale if value is not None else None,
                        }
                    )
        return result

    return read_sample(read)


def core_types():
    result = {}
    for pmu, kind in (("cpu_core", "P"), ("cpu_atom", "E")):
        cpus = text(SYS / "bus/event_source/devices" / pmu / "cpus")
        for part in (cpus or "").split(","):
            start, _, end = part.partition("-")
            if start.isdecimal() and (end or start).isdecimal():
                for index in range(int(start), int(end or start) + 1):
                    result[f"cpu{index}"] = kind
    return result


def collect_cores(previous=None):
    def read():
        old = previous.value if previous else None
        baseline = old["times"] if old else {}
        cached = {core["name"]: core for core in old["cores"]} if old else {}
        now = monotonic()
        refresh = not old or now >= old["refresh"]
        kinds = core_types() if refresh else old["kinds"]
        times = {}
        cores = []
        for line in (text(PROC / "stat") or "").splitlines():
            if not line.startswith("cpu"):
                break
            name, *parts = line.split()
            if not name[3:].isdigit():
                continue
            ticks = list(map(int, parts[:8]))
            idle = sum(ticks[3:5])
            busy = sum(ticks) - idle
            times[name] = (busy, idle)
            old_busy, old_idle = baseline.get(name, (busy, idle))
            active = busy - old_busy
            total = active + idle - old_idle
            percent = (
                100 * active / total if total > 0 and 0 <= active <= total else None
            )
            policy = SYS / "devices/system/cpu" / name / "cpufreq"
            freq = number(policy / "scaling_cur_freq")
            if refresh or name not in cached:
                cached[name] = {
                    "siblings": text(policy.parent / "topology/core_cpus_list"),
                    "policy_cpus": text(policy / "related_cpus"),
                    "max_mhz": (number(policy / "cpuinfo_max_freq") or 0) / 1000
                    or None,
                }
            cores.append(
                {
                    "name": name,
                    "usage_percent": percent,
                    "frequency_mhz": freq / 1000 if freq is not None else None,
                    "kind": kinds.get(name),
                    "siblings": cached[name]["siblings"],
                    "policy_cpus": cached[name]["policy_cpus"],
                    "max_mhz": cached[name]["max_mhz"],
                }
            )
        groups = {c["siblings"] for c in cores}
        anchor = old.get("anchor") if old else None
        if not old or (refresh and anchor is None and now <= uptime.EARLY_SECONDS):
            anchor = uptime.early_boot()
        duration, booted_at, source = uptime.estimate(
            text(PROC / "uptime"), now, datetime.now(UTC), anchor
        )
        return {
            "refresh": now + 30 if refresh else old["refresh"],
            "model": fields(PROC / "cpuinfo").get("model name")
            if refresh
            else old["model"],
            "anchor": anchor,
            "uptime_seconds": duration,
            "booted_at": booted_at,
            "uptime_source": source,
            "physical_cores": len(groups) if groups and None not in groups else None,
            "kinds": kinds,
            "cores": cores,
            "times": times,
        }

    return read_sample(read)


def collect_drives(previous=None):
    def read():
        counters = psutil.disk_io_counters(perdisk=True, nowrap=False) or {}
        now = monotonic()
        old = previous.value if previous else None
        devices = {}
        for name, counter in counters.items():
            path = SYS / "block" / name
            if number(path / "queue/rotational") != 0 or not (path / "device").exists():
                continue
            before = old["devices"].get(name) if old else None
            read_rate = write_rate = None
            status = "warming_up"
            if before:
                elapsed = now - old["time"]
                r = counter.read_bytes - before["read"]
                w = counter.write_bytes - before["write"]
                if elapsed <= 0:
                    status = "invalid_interval"
                elif min(r, w) < 0:
                    status = "counter_reset"
                else:
                    status = "ok"
                    read_rate, write_rate = r / elapsed, w / elapsed
            # Linux block size is expressed in 512-byte sectors.
            sectors = number(path / "size")
            devices[name] = {
                "capacity_bytes": sectors * 512 if sectors and sectors > 0 else None,
                "model": text(path / "device/model"),
                "read": counter.read_bytes,
                "write": counter.write_bytes,
                "read_bps": read_rate,
                "write_bps": write_rate,
                "status": status,
            }
        return {"time": now, "devices": devices}

    return read_sample(read)


def pci_model(device):
    driver = text(device / "uevent") or ""
    return (
        " · ".join(
            line.split("=", 1)[1]
            for line in driver.splitlines()
            if line.startswith(("DRIVER=", "PCI_ID="))
        )
        or None
    )


def links():
    try:
        return psutil.net_if_stats()
    except (OSError, psutil.Error):
        return {}


def wireless_rate(name):
    # Linux wireless.h SIOCGIWRATE returns iw_param.value in bits/s.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            request = struct.pack("16s16x", name.encode())
            response = fcntl.ioctl(sock, 0x8B21, request)
            value = struct.unpack_from("i", response, 16)[0]
            return value if value > 0 else None
    except OSError:
        return None


def link_state(name):
    path = SYS / "class/net" / name
    carrier = number(path / "carrier")
    return {
        "connected": bool(carrier) if carrier in (0, 1) else None,
        "wireless": (path / "wireless").is_dir() or (path / "phy80211").exists(),
    }


def link(name, stats):
    path = SYS / "class/net" / name
    speed = stats[name].speed if name in stats else None
    bits = speed * 1000000 if speed and speed > 0 else None
    if bits is None and (path / "wireless").is_dir():
        bits = wireless_rate(name)
    return pci_model(path / "device"), bits


def collect_modules():
    def read():
        result = []
        for dimm in entries(SYS / "devices/system/edac/mc", "mc*/dimm*"):
            size = number(dimm / "size")
            if size and size > 0:
                result.append(
                    {
                        "name": dimm.parent.name + " · " + dimm.name,
                        "kind": text(dimm / "dimm_mem_type"),
                        "size_bytes": size * 1024**2,
                    }
                )
        return result

    return read_sample(read)
