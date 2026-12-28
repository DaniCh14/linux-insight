"""Bounded read-only evidence for local inference. Never copy free-form system text."""

import re
from collections import defaultdict
from datetime import datetime
from statistics import fmean

from app.ai.journal import KNOWN_UNITS
from app.collectors.gpu import GPU_APPS
from app.schemas.details import Process, Processes
from app.services import systemd

APPS = {
    "firefox-esr": "Firefox",
    "thunderbird": "Thunderbird",
    "brave-browser": "Brave",
    "google-chrome": "Chrome",
    "codex": "Codex",
    "codex-desktop": "Codex",
    "node": "Node.js",
    "nodejs": "Node.js",
    "npm": "npm",
    "python": "Python",
    "python3": "Python",
    "java": "Java",
    "rustc": "Rust compiler",
    "cargo": "Cargo",
    "gcc": "GCC",
    "cc1": "GCC",
    "electron": "Electron",
    "nautilus": "Files",
    "gnome-terminal-server": "GNOME Terminal",
    "gnome-system-monitor": "GNOME System Monitor",
    "gnome-software": "GNOME Software",
    "gnome-control-center": "GNOME Settings",
    "gnome-text-editor": "GNOME Text Editor",
    "soffice.bin": "LibreOffice",
    "spotify": "Spotify",
    "telegram-desktop": "Telegram",
    "slack": "Slack",
    "zoom": "Zoom",
    "pipewire": "PipeWire",
    "pipewire-pulse": "PipeWire Pulse",
    "wireplumber": "WirePlumber",
    "pulseaudio": "PulseAudio",
    "tracker-miner-fs-3": "Tracker",
    "dockerd": "Docker",
    "qemu-system-x86_64": "QEMU",
    "virtualboxvm": "VirtualBox",
    "postgres": "PostgreSQL",
    "mysqld": "MySQL",
    "systemd": "systemd",
    "dbus-daemon": "D-Bus",
    **{
        s.removesuffix(".service").casefold(): s.removesuffix(".service")
        for s in KNOWN_UNITS
    },
    **GPU_APPS,
}
PID = re.compile(r"\b(?:pid|procesul|process)\s*[:#=]?\s*(\d{1,6})\b", re.IGNORECASE)


def mentions(question: str, label: str) -> bool:
    return bool(
        label
        and re.search(
            r"(?<!\w)" + re.escape(label) + r"(?!\w)", question, re.IGNORECASE
        )
    )


def app_name(row: Process) -> str | None:
    name = (row.executable or row.name).casefold()
    if re.fullmatch(r"python3\.\d{1,2}", name):
        return "Python"
    return APPS.get(name)


def process_text(rows: list[Process]) -> str:
    rates = [row.cpu_percent for row in rows if row.cpu_percent is not None]
    cpu = f"{sum(rates):.1f}%" if rates else "unavailable"
    if rates and len(rates) < len(rows):
        cpu += " (partial)"
    rss = sum(row.rss_bytes for row in rows) / 2**20
    return f"CPU {cpu}, RSS {rss:.1f} MiB"


def processes(value: Processes, question: str) -> dict:
    rows = value.rows
    groups = defaultdict(list)
    pid = PID.search(question)
    requested = []
    words = set(re.findall(r"[\w.+-]+", question.casefold()))
    requested_apps = {app for app in APPS.values() if mentions(question, app)}
    explicit = re.search(
        r"\b(?:procesul|proces|aplicatia|aplicația|process|app)\s+([\w.+-]+)",
        question.casefold(),
    )
    for row in rows:
        app = app_name(row)
        if app:
            groups[app].append(row)
        if pid:
            if row.pid == int(pid[1]):
                requested.append(row)
        elif app in requested_apps or any(
            name
            and name.casefold() in words
            and (
                name.casefold() in APPS or (explicit and name.casefold() == explicit[1])
            )
            for name in (row.executable, row.name, row.application)
        ):
            requested.append(row)

    fields = {
        "visible_processes": len(rows),
        "recognized_processes": sum(map(len, groups.values())),
    }
    if pid and not requested:
        fields["requested_PID"] = "not found in visible processes"
        return fields
    if requested_apps and not requested:
        fields["requested_app"] = "no recognized match in visible processes"
    if requested:
        for name, group in groups.items():
            if not pid and len(requested_apps) > 1 and name in requested_apps:
                fields[f"{name} group ({len(group)} processes)"] = process_text(group)
        fields["requested_match_count"] = len(requested)
        if pid or len(requested_apps) <= 1:
            fields["requested_total"] = process_text(requested)
        for row in sorted(requested, key=lambda r: r.rss_bytes, reverse=True)[:5]:
            fields[f"{app_name(row) or 'Unidentified'} PID {row.pid}"] = process_text(
                [row]
            )
        return fields

    if groups and re.search(
        r"\b(?:lista|toate|rulează|ruleaza|running|list|all)\b", question, re.IGNORECASE
    ):
        fields["recognized_labels"] = sorted(groups)[:40]

    # Keep CPU and RSS together. Never pair two independent sorted columns.
    def cpu(row):
        return row.cpu_percent if row.cpu_percent is not None else -1

    by_cpu = sorted((r for r in rows if cpu(r) > 0), key=cpu, reverse=True)
    by_ram = sorted(rows, key=lambda r: r.rss_bytes, reverse=True)
    selected = {r.pid: r for r in [*by_cpu[:5], *by_ram[:5]]}
    for row in selected.values():
        label = app_name(row) or "Unidentified"
        fields[f"{label} PID {row.pid}"] = process_text([row])
    # A browser split across many workers can outrank any individual process.
    multi = [(name, group) for name, group in groups.items() if len(group) > 1]
    for key in (
        lambda pair: sum(max(cpu(r), 0) for r in pair[1]),
        lambda pair: sum(r.rss_bytes for r in pair[1]),
    ):
        for name, group in sorted(multi, key=key, reverse=True)[:3]:
            fields[f"{name} group ({len(group)} processes)"] = process_text(group)
    return fields


def services(result: systemd.Result, question: str) -> dict:
    fields = {}
    allowed = {
        "active",
        "inactive",
        "failed",
        "activating",
        "deactivating",
        "reloading",
        "unloaded",
    }
    units = [u for u in result.units if u.name in KNOWN_UNITS and u.state in allowed]
    requested = {
        u.name for u in units if mentions(question, u.name.removesuffix(".service"))
    }
    for unit in sorted(
        units, key=lambda u: (u.name not in requested, u.state != "failed")
    ):
        if unit.name in requested or unit.state in {"active", "failed"}:
            fields[unit.name] = unit.state
            if len(fields) == 20:
                break
    return fields


def hardware(label: str, value) -> dict:
    fields = {}
    if label == "processor":
        fields["logical_CPUs"] = len(value.cores)
        if value.physical_cores:
            fields["physical_cores"] = value.physical_cores
        if value.uptime_seconds is not None:
            fields["uptime_minutes"] = round(value.uptime_seconds / 60)
        active = sorted(
            (c.usage_percent for c in value.cores if c.usage_percent is not None),
            reverse=True,
        )
        if active:
            fields["busiest_logical_CPUs_%"] = [round(x, 1) for x in active[:4]]
        clocks = [c.frequency_mhz for c in value.cores if c.frequency_mhz is not None]
        if clocks:
            fields["frequency_range_MHz"] = [round(min(clocks)), round(max(clocks))]
    if label == "cpu sensors":
        for chip in (
            "coretemp",
            "k10temp",
            "zenpower",
            "cpu_thermal",
            "nvme",
            "acpitz",
            "amdgpu",
            "iwlwifi_1",
        ):
            temps = [
                s.value
                for s in value
                if s.unit == "°C"
                and s.value is not None
                and s.name.split(" · ")[0] == chip
            ]
            if temps:
                fields[chip + "_min_max_°C"] = [
                    round(min(temps), 1),
                    round(max(temps), 1),
                ]
        fans = [
            round(s.value) for s in value if s.unit == "RPM" and s.value is not None
        ]
        fields["fan_RPM"] = fans[:6] or "unavailable"
    if label == "modules" and value:
        fields["module_sizes_MiB"] = [round(d.size_bytes / 2**20) for d in value[:8]]
    if label == "battery":
        health = [
            round(b.health_percent, 1) for b in value if b.health_percent is not None
        ]
        if health:
            fields["health_%"] = health[:4]
    if label == "root":
        fields["available_GiB"] = round(value.available_bytes / 2**30, 2)
        fields["total_GiB"] = round(value.total_bytes / 2**30, 2)
    if label == "SSD":
        for i, drive in enumerate(list(value.devices.values())[:6], 1):
            for key, rate in (("read", drive.read_bps), ("write", drive.write_bps)):
                if rate is not None:
                    fields[f"SSD_{i}_{key}_MiB/s"] = round(rate / 2**20, 2)
    if label == "network":
        for i, (name, interface) in enumerate(list(value.interfaces.items())[:8], 1):
            category = (
                "loopback"
                if name == "lo"
                else "Wi-Fi"
                if name.startswith("wl")
                else "Ethernet"
                if name.startswith(("en", "eth"))
                else "other"
            )
            for key, rate in (
                ("in", interface.received_bytes_per_second),
                ("out", interface.sent_bytes_per_second),
            ):
                if rate is not None:
                    fields[f"{category}_{i}_{key}_KiB/s"] = round(rate / 1024, 1)
    return fields


def history(rows, alerts, now: datetime) -> dict:
    fields = {"samples": len(rows)}
    for metric in ("cpu", "ram", "swap", "disk"):
        rates = [v for r in rows if (v := getattr(r, metric)) is not None]
        if rates:
            fields[metric + "_mean_%"] = round(fmean(rates), 1)
    recent = [a for a in alerts if 0 <= (now - a.measured_at).total_seconds() <= 600]
    for i, a in enumerate(recent[:5], 1):
        fields[f"alert_{i}_{a.metric}_%"] = (
            f"{round(a.value, 1)} at {a.measured_at.isoformat(timespec='seconds')}"
        )
    return fields


def select_topics(plain: str, words: set[str], topics: list[str]) -> list[str]:
    """Expand only local questions. Keep generic explanations free of telemetry."""
    if (
        not topics
        and re.search(
            r"^(ce (este|e|inseamna|sunt)|what (is|are)|how does|cum functioneaza|explica|explain|define|defineste)\b",
            plain,
        )
        and not PID.search(plain)
        and not words.intersection(
            {"procesul", "ruleaza", "running", "foloseste", "using"}
        )
    ):
        return []

    def has(keywords: str) -> bool:
        return bool(words.intersection(keywords.split()))

    topics = topics.copy()
    if has(
        "calculator calculatorul laptop laptopul pc sistem sistemul computer system"
    ) and has(
        "intampla greu lent lag blocat incet status stare happening slow incetineste"
    ):
        topics.extend(
            [
                "get_cpu_usage",
                "get_memory_info",
                "get_top_processes",
                "get_performance_history",
                "get_gpu_stats",
            ]
        )

    pressure = (
        has(
            "mult mare plin plina ridicat ridicata solicitat ocupa mananca incarca "
            "lucreaza consuma cine why busy high using top ruleaza active running dc"
        )
        or "de ce" in plain
    )
    if pressure or has("foloseste folosesc usage utilizare utilizarea"):
        if has("cpu cpuul procesor procesorul procesorului processor"):
            topics.append("get_cpu_usage")
        if has("ram ramul memorie memoria memoriei memory swap"):
            topics.append("get_memory_info")
    if has(
        "ventilator ventilatoare ventilatorul ventilatoarele rpm fan fans temperaturile incinge fierbinte"
    ):
        topics.append("get_cpu_temperature")
    if has("resurse resursele resources") and pressure:
        topics.extend(
            ["get_cpu_usage", "get_memory_info", "get_top_processes", "get_gpu_stats"]
        )
    if has(
        "proces procese procesele procesul process processes aplicatie aplicatia aplicatii aplicatiile programe programele pid"
    ) or PID.search(plain):
        topics.append("get_top_processes")
    if pressure and set(topics).intersection(
        {"get_cpu_usage", "get_memory_info", "get_cpu_temperature"}
    ):
        topics.append("get_top_processes")
    if has("serviciu serviciul servicii serviciile services systemd") or (
        has("ruleaza activ active pornit oprit failed running status")
        and any(mentions(plain, s.removesuffix(".service")) for s in KNOWN_UNITS)
    ):
        topics.append("get_running_services")
    if has("temperaturi temperatura temperature temperatures") and (
        pressure or has("am arata verifica sunt")
    ):
        topics.append("get_cpu_temperature")
    if has("alerte alerta alerts istoricul istoric evolutia"):
        topics.append("get_performance_history")
    if has("uptime nuclee frecventa cores threads"):
        topics.append("get_cpu_usage")
    if has("baterie bateria battery bateriei") and (
        pressure or has("sanatatea health tine descarca bateriei starea")
    ):
        topics.append("get_battery_info")
    if has("ssd discului discul disk") and (pressure or has("scrie citeste viteza")):
        topics.append("get_disk_usage")
    if has("reteaua retea internet trafic traficul wifi network") and (
        pressure or has("viteza lent")
    ):
        topics.append("get_network_stats")
    if (pressure or has("dar and acum now ram cpu foloseste")) and any(
        mentions(plain, app) for app in set(APPS.values())
    ):
        topics.append("get_top_processes")
    return list(dict.fromkeys(topics))
