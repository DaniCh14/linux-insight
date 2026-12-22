"""Intel DRM client accounting is partial when other clients are inaccessible."""

from collections import Counter
from time import monotonic

from . import hardware as hw
from .sample import read_sample


def clients():
    result = {}
    for proc in hw.entries(hw.PROC, "[0-9]*"):
        for fd in hw.entries(proc / "fd", "*"):
            try:
                if not str(fd.readlink()).startswith("/dev/dri/"):
                    continue
            except OSError:
                continue
            data = hw.fields(proc / "fdinfo" / fd.name)
            if (
                data.get("drm-driver") in ("i915", "xe")
                and "drm-client-id" in data
                and "drm-pdev" in data
            ):
                result[data["drm-pdev"], data["drm-client-id"]] = data
    return result


def accounting(rows):
    engines = {}
    memory = Counter()
    for client, row in rows.items():
        for key, value in row.items():
            parts = value.split()
            if len(parts) != 2 or not parts[0].isdigit():
                continue
            amount = int(parts[0])
            if key.startswith("drm-engine-") and parts[1] == "ns":
                engines[client, key] = amount
            for region in ("system", "local", "vram"):
                if (
                    key.startswith(("drm-memory-" + region, "drm-total-" + region))
                    and parts[1] == "KiB"
                ):
                    # Prefer the modern name if the driver also exports its alias.
                    if (
                        key.startswith("drm-memory-")
                        and key.replace("memory", "total") in row
                    ):
                        continue
                    memory["shared" if region == "system" else "vram"] += amount * 1024
    return engines, memory


def collect_gpu(previous=None):
    def read():
        devices = {}
        cards = [
            card
            for card in hw.entries(hw.SYS / "class/drm", "card[0-9]*")
            if card.name[4:].isdigit()
        ]
        rows = (
            clients()
            if any(hw.text(c / "device/vendor") == "0x8086" for c in cards)
            else {}
        )
        now = monotonic()
        old = previous.value if previous else None
        for card in cards:
            device = card / "device"
            pci = device.resolve().name
            engines, memory = accounting(
                {client: data for (slot, client), data in rows.items() if slot == pci}
            )
            usage = hw.number(device / "gpu_busy_percent")
            source = "DRM sysfs"
            before = old["devices"].get(card.name) if old else None
            if usage is None and before and now > old["time"]:
                busy = Counter()
                for key, value in engines.items():
                    prior = before["engines"].get(key)
                    if prior is not None and value >= prior:
                        busy[key[1]] += value - prior
                if busy:
                    usage = min(100, max(busy.values()) / ((now - old["time"]) * 1e7))
                    source = "DRM fdinfo · busiest engine class (visible clients)"
            vram = hw.number(device / "mem_info_vram_used")
            devices[card.name] = {
                "model": hw.pci_model(device),
                "usage_percent": usage,
                "source": source,
                "shared_bytes": memory.get("shared"),
                "vram_used_bytes": vram if vram is not None else memory.get("vram"),
                "vram_total_bytes": hw.number(device / "mem_info_vram_total"),
                "engines": engines,
            }
        return {"time": now, "devices": devices}

    return read_sample(read)
