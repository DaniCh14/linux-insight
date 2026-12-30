"""Intel DRM client accounting is partial when other clients are inaccessible."""

import os
from collections import Counter
from time import monotonic

from . import hardware as hw
from .applications import executable
from .sample import read_sample

# Fixed display hints only. Never retain arbitrary process strings in GPU data.
GPU_APPS = {
    "firefox": "Firefox",
    "firefox-bin": "Firefox",
    "chrome": "Chrome",
    "chromium": "Chromium",
    "chromium-browser": "Chromium",
    "brave": "Brave",
    "msedge": "Edge",
    "gnome-shell": "GNOME Shell",
    "kwin_wayland": "KWin",
    "kwin_x11": "KWin",
    "xorg": "Xorg",
    "xwayland": "Xwayland",
    "code": "VS Code",
    "discord": "Discord",
    "obs": "OBS Studio",
    "vlc": "VLC",
    "mpv": "mpv",
    "ffmpeg": "FFmpeg",
    "blender": "Blender",
    "steam": "Steam",
    "steamwebhelper": "Steam",
    "ollama": "Ollama",
    "ollama_llama_server": "Ollama",
}
UNKNOWN = "Unidentified clients"


def discover():
    paths = []
    for proc in hw.entries(hw.PROC, "[0-9]*"):
        directory = str(proc / "fd") + "/"
        try:
            files = os.listdir(directory)
        except OSError:
            continue
        for fd in files:
            try:
                if os.readlink(directory + fd).startswith("/dev/dri/"):
                    paths.append(proc / "fdinfo" / fd)
            except OSError:
                continue
    return paths


def clients(paths):
    result = {}
    apps = {}
    for path in paths:
        data = hw.fields(path)
        if (
            data.get("drm-driver") in ("i915", "xe")
            and "drm-client-id" in data
            and "drm-pdev" in data
        ):
            proc = path.parent.parent
            if proc not in apps:
                apps[proc] = GPU_APPS.get((executable(proc) or "").casefold(), UNKNOWN)
            key = data["drm-pdev"], data["drm-client-id"]
            label = apps[proc]
            # One DRM file can be shared by multiple processes.
            if key in result and result[key]["app"] != label:
                label = UNKNOWN
            data["app"] = label
            result[key] = data
    return result


def accounting(rows):
    engines = {}
    memory = Counter()
    for client, row in rows.items():
        for key, value in row.items():
            parts = value.split()
            if parts == ["0"]:
                parts.append("ns" if key.startswith("drm-engine-") else "B")
            if len(parts) != 2 or not parts[0].isdigit():
                continue
            amount = int(parts[0])
            if key.startswith("drm-engine-") and parts[1] == "ns":
                engines[client, key] = amount
            factor = {"B": 1, "KiB": 1024, "MiB": 1024**2, "GiB": 1024**3}.get(parts[1])
            if not factor:
                continue
            if key.startswith("drm-resident-system"):
                memory["resident"] += amount * factor
            for region, group in (
                ("system", "shared"),
                ("stolen-system", "reserved"),
                ("local", "vram"),
                ("vram", "vram"),
            ):
                if key.startswith(("drm-memory-" + region, "drm-total-" + region)):
                    if (
                        key.startswith("drm-memory-")
                        and key.replace("memory", "total") in row
                    ):
                        continue
                    memory[group] += amount * factor
    return engines, memory


def reserved_capacity():
    # An unprivileged kernel can redact both addresses to zero.
    total = 0
    for line in (hw.text(hw.PROC / "iomem") or "").splitlines():
        limits, _, label = line.partition(":")
        if label.strip() != "Graphics Stolen Memory":
            continue
        try:
            start, end = (int(v, 16) for v in limits.split("-"))
        except ValueError:
            return None
        if end <= start:
            return None
        total += end - start + 1
    return total or None


def collect_gpu(previous=None):
    def read():
        devices = {}
        cards = [
            card
            for card in hw.entries(hw.SYS / "class/drm", "card[0-9]*")
            if card.name[4:].isdigit()
        ]
        old = previous.value if previous else None
        # Rediscover descriptors less often than we read engine counters.
        paths = []
        due = 0
        if any(hw.text(c / "device/vendor") == "0x8086" for c in cards):
            if old and monotonic() < old["due"]:
                paths, due = old["paths"], old["due"]
            else:
                paths = discover()
                due = monotonic() + 30
        rows = clients(paths)
        now = monotonic()
        for card in cards:
            device = card / "device"
            pci = device.resolve().name
            visible = {
                client: data for (slot, client), data in rows.items() if slot == pci
            }
            engines, memory = accounting(visible)
            owners = {
                client: row.get("app", UNKNOWN) for client, row in visible.items()
            }
            usage = hw.number(device / "gpu_busy_percent")
            source = "DRM sysfs"
            before = old["devices"].get(card.name) if old else None
            percentages = {}
            apps = {}
            if before and now > old["time"]:
                busy = Counter()
                contributions = Counter()
                scale = (now - old["time"]) * 1e7
                for key, value in engines.items():
                    prior = before["engines"].get(key)
                    if prior is not None and value >= prior:
                        client, field = key
                        engine = field.removeprefix("drm-engine-")
                        delta = value - prior
                        busy[engine] += delta
                        owner = owners[client]
                        if before["owners"].get(client) != owner:
                            owner = UNKNOWN
                        if delta:
                            contributions[owner, engine] += delta
                percentages = {k: min(100, v / scale) for k, v in busy.items()}
                for (owner, engine), delta in contributions.items():
                    apps.setdefault(owner, {})[engine] = min(100, delta / scale)
                if percentages and usage is None:
                    usage = max(percentages.values())
                    source = "DRM fdinfo · busiest engine class (visible clients)"
            vram = hw.number(device / "mem_info_vram_used")
            devices[card.name] = {
                "integrated": pci.endswith(":00:02.0")
                and hw.text(device / "vendor") == "0x8086"
                and not hw.number(device / "mem_info_vram_total"),
                "model": hw.pci_model(device),
                "usage_percent": usage,
                "source": source,
                "shared_bytes": memory.get("shared"),
                "resident_bytes": memory.get("resident"),
                "reserved_used_bytes": memory.get("reserved"),
                "reserved_total_bytes": reserved_capacity()
                if len(cards) == 1 and "reserved" in memory
                else None,
                "vram_used_bytes": vram if vram is not None else memory.get("vram"),
                "vram_total_bytes": hw.number(device / "mem_info_vram_total"),
                "engines": engines,
                "owners": owners,
                "app_engine_percent": apps,
                "engine_percent": percentages,
            }
        return {"time": now, "devices": devices, "paths": paths, "due": due}

    return read_sample(read)
