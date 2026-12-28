"""Project shared readings into a closed vocabulary of diagnostic summaries."""

import asyncio
import re
import unicodedata
from datetime import UTC, datetime
from typing import NamedTuple

from app.ai import local as details
from app.ai.journal import summarize_journal
from app.collectors.gpu import GPU_APPS, UNKNOWN
from app.schemas.details import GPU, Graphics
from app.services import systemd
from app.services.history import usage
from app.services.metrics import MetricsService

TOPICS = {
    "get_cpu_usage": "cpu procesor procesorul procesorului processor",
    "get_cpu_temperature": "temperatura temperaturi temperature thermal hot incalzeste overheating",
    "get_memory_info": "ram swap memory memoria memorie memoriei",
    "get_gpu_stats": "gpu gpul gpului igpu igpul graphics grafica video",
    "get_top_processes": "proces procese procesele process processes apps aplicatii aplicatie consumes consuma",
    "get_disk_usage": "disk disc discul ssd storage spatiu filesystem",
    "get_network_stats": "network traffic internet retea reteaua trafic wifi",
    "get_battery_info": "battery baterie bateria charge autonomy autonomie",
    "get_system_logs": "warning warnings error errors eroare eroarea erori erorile avertismente avertismentele journal jurnal jurnalul log logs loguri logurile",
    "get_running_services": "services service servicii serviciile systemd",
    "get_performance_history": "history istoric trend recent earlier recentul evolutie",
}


class Intent(NamedTuple):
    topics: list[str]
    language: str
    temperature: float
    explanation: bool = False


def model_latency(words: set[str]) -> bool:
    model = words.intersection(
        {"ollama", "qwen", "model", "modelul", "modelului", "llm", "chatbot"}
    )
    request = words.intersection(
        {
            "intrebare",
            "intrebarea",
            "raspuns",
            "raspunsul",
            "raspunde",
            "question",
            "answer",
            "request",
            "prompt",
            "response",
            "reply",
        }
    )
    first = words.intersection({"first", "initial", "prima", "primul"})
    timing = words.intersection(
        {
            "slow",
            "slower",
            "faster",
            "latency",
            "delay",
            "longer",
            "loading",
            "load",
            "lent",
            "lenta",
            "incet",
            "rapid",
            "dureaza",
            "timp",
            "intarziere",
            "incarca",
            "greu",
        }
    )
    return bool(timing and (model or (request and first)))


def intent(question: str, *, on_device: bool = False) -> Intent:
    normalized = unicodedata.normalize("NFD", question.lower())
    plain = "".join(c for c in normalized if not unicodedata.combining(c))
    words = set(re.findall("[a-z]+", plain))
    topics = [name for name, keys in TOPICS.items() if words.intersection(keys.split())]
    if "get_cpu_temperature" in topics and not words.intersection(
        {"usage", "utilizare", "load"}
    ):
        topics = [name for name in topics if name != "get_cpu_usage"]
    english = [
        "why",
        "explain",
        "ideas",
        "creative",
        "chat",
        "how",
        "what",
        "which",
        "is",
        "my",
        "show",
        "are",
        "check",
        "the",
        "high",
        "low",
        "slow",
        "first",
        "slower",
        "usage",
        "running",
        "please",
        "temperature",
        "memory",
        "battery",
        "network",
        "services",
        "processes",
        "history",
        "errors",
        "tell",
        "who",
        "when",
        "where",
        "write",
        "hello",
        "can",
        "does",
    ]
    romanian = [
        "de",
        "ce",
        "cum",
        "care",
        "este",
        "mele",
        "meu",
        "cat",
        "sunt",
        "spune",
        "explica",
        "scrie",
        "salut",
        "pentru",
        "as",
        "vrea",
    ]
    language = (
        "English"
        if words.intersection(english) and not words.intersection(romanian)
        else "Romanian"
    )

    # Distinguish a concept from a request for readings on this machine.
    local = [
        "my",
        "mine",
        "now",
        "currently",
        "check",
        "available",
        "used",
        "running",
        "meu",
        "mea",
        "mele",
        "am",
        "acum",
        "verifica",
        "arata",
        "afiseaza",
        "folosesc",
        "utilizarea",
        "ocupata",
        "liberi",
        "folosita",
        "consuma",
        "liber",
        "libera",
        "disponibil",
        "disponibila",
        "ocupat",
        "laptopul",
        "calculatorul",
        "sistemul",
        "procesele",
        "serviciile",
        "traficul",
        "incalzeste",
        "overheating",
        "logurile",
        "jurnalul",
    ]
    conceptual = re.search(
        r"\b(what (is|are)|how does|ce (este|e|inseamna|sunt)|cum functioneaza|"
        r"explain|explica|difference|diferenta|compare|compara|define|defineste)\b",
        plain,
    )
    metric = len(words) <= 2 or words.intersection(
        {
            "usage",
            "utilizare",
            "consum",
            "high",
            "low",
            "hot",
            "spatiu",
            "current",
            "curent",
            "actual",
        }
    )
    gpu_activity = "get_gpu_stats" in topics and words.intersection(
        {
            "lucreaza",
            "solicitat",
            "foloseste",
            "utilizeaza",
            "incarcat",
            "mult",
            "mare",
            "intens",
            "ridicat",
            "ridicata",
            "incarca",
            "using",
            "busy",
            "spiking",
            "solicita",
            "utilizarea",
            "folosit",
        }
    )
    # In Diagnostics, an operational question refers to this host by default.
    # Preserve explicit conceptual questions and requests for general examples.
    general = re.search(
        r"\b(in general|generally|typically|de obicei|de regula)\b", plain
    ) or words.intersection(
        [
            "poezie",
            "poem",
            "story",
            "poveste",
            "gluma",
            "joke",
            "fiction",
            "traducere",
            "translate",
        ]
    )
    device_request = words.intersection(local) or (
        on_device
        and (
            re.search(r"\b(de ce|ce e cu|ce este cu|what is using)\b", plain)
            or words.intersection({"procesul", "using", "ruleaza", "foloseste"})
            or details.PID.search(plain)
        )
    )
    if conceptual and not device_request and not (gpu_activity and "de ce" in plain):
        general = True
    operational = on_device and (
        plain.endswith("?")
        or re.search(
            r"\b(cat|cata|cate|cati|cine|care|cum|ce|merge|merg|lucreaza|ocupa|mananca|"
            r"folosesc|utilizeaza|top|status|starea|sunt|apar|aparut|functioneaza|dar|"
            r"why|how|which|who|uses|taking|left|remaining|what|viteza|multa|"
            r"descarca|tine|probleme|alerte|yesterday|ieri|today|azi)\b",
            plain,
        )
    )
    if general or not (device_request or metric or operational or gpu_activity):
        topics = []
    latency = model_latency(words)
    if (
        not topics
        and not latency
        and not general
        and words.intersection({"slow", "lent", "incet", "lag", "blocheaza"})
        and words.intersection(
            {
                "laptop",
                "laptopul",
                "calculatorul",
                "computer",
                "pc",
                "sistemul",
                "system",
            }
        )
    ):
        topics = [
            "get_cpu_usage",
            "get_memory_info",
            "get_top_processes",
            "get_performance_history",
        ]
    if on_device and not latency and not general:
        topics = details.select_topics(plain, words, topics)
    # CPU and RSS rankings cannot identify clients of the GPU, disk or network.
    if (
        "get_top_processes" in topics
        and set(topics).intersection(
            {"get_gpu_stats", "get_network_stats", "get_disk_usage"}
        )
        and not set(topics).intersection({"get_cpu_usage", "get_memory_info"})
        and not words.intersection({"pid", "rss"})
    ):
        topics.remove("get_top_processes")
    # Explicit technical requests take precedence over conversational wording.
    technical = "get_system_logs" in topics or words.intersection(
        {
            "json",
            "log",
            "loguri",
            "logurile",
            "journal",
            "jurnal",
            "logs",
            "monitor",
            "monitoring",
            "monitorizare",
            "monitorizeaza",
            "command",
            "commands",
            "comanda",
            "comenzi",
            "shell",
            "terminal",
            "bash",
        }
    )
    creative = words.intersection(
        [
            "brainstorm",
            "brainstorming",
            "ideas",
            "idei",
            "creative",
            "creativ",
            "creativitate",
        ]
    )
    conversational = words.intersection(
        [
            "explain",
            "explanation",
            "explica",
            "explicatii",
            "explicatie",
            "chat",
            "discutam",
            "talk",
        ]
    )
    if technical:
        temperature = 0.0
    elif creative:
        temperature = 0.9
    elif conversational or not topics:
        temperature = 0.65
    else:
        temperature = 0.0
    return Intent(topics[:5], language, temperature, latency)


def summarize(name, value):
    match name:
        case "get_cpu_usage":
            if value.usage_percent is not None:
                return {"busy_%": round(value.usage_percent)}
        case "get_memory_info" if value.total_bytes:
            return {
                "used_%": round(usage(value)),
                "total_MiB": round(value.total_bytes / 2**20),
                "available_MiB": round(value.available_bytes / 2**20),
            }
        case "get_disk_usage":
            if (used := usage(value)) is not None:
                return {"used_%": round(used)}
        case "get_cpu_temperature":
            temps = [
                s.value
                for s in value
                if s.unit == "°C"
                and s.value is not None
                and s.name.split(" · ")[0]
                in {"coretemp", "k10temp", "zenpower", "cpu_thermal"}
            ]
            if temps:
                return {"peak_°C": round(max(temps))}
        case "get_battery_info":
            charges = [b.charge_percent for b in value if b.charge_percent is not None]
            if charges:
                return {"min_charge_%": round(min(charges))}
        case "get_top_processes" if value.rows:
            cpu = [
                round(p.cpu_percent) for p in value.rows if p.cpu_percent is not None
            ]
            rss = [round(p.rss_bytes / 2**20) for p in value.rows]
            return {
                "top_cpu_%": sorted(cpu, reverse=True)[:3],
                "top_RSS_MiB": sorted(rss, reverse=True)[:3],
            }
        case "get_network_stats":
            rates = [
                (i.received_bytes_per_second, i.sent_bytes_per_second)
                for i in value.interfaces.values()
                if i.received_bytes_per_second is not None
                and i.sent_bytes_per_second is not None
            ]
            if rates:
                return {
                    "in_KiB/s": round(sum(r for r, _ in rates) / 1024),
                    "out_KiB/s": round(sum(s for _, s in rates) / 1024),
                }


GPU_ENGINES = {
    "render": "Render/3D",
    "video": "Video",
    "copy": "Copy",
    "video-enhance": "Video enhancement",
    "compute": "Compute",
}


def busiest(graphics: Graphics) -> GPU | None:
    return max(
        (
            device
            for device in graphics.devices.values()
            if device.usage_percent is not None
        ),
        key=lambda device: device.usage_percent,
        default=None,
    )


def gpu_fields(device: GPU, *, local: bool) -> dict:
    fields = {
        "max_busy_%": round(device.usage_percent, 1),
        "measurement": "busiest visible engine"
        if device.source.startswith("DRM fdinfo")
        else "device busy",
    }
    engines = {
        key: rate for key, rate in device.engine_percent.items() if key in GPU_ENGINES
    }
    for key in sorted(engines, key=engines.__getitem__, reverse=True):
        fields[GPU_ENGINES[key] + "_%"] = round(engines[key], 1)
    if local:
        for label, amount in (
            ("resident_shared_MiB", device.resident_bytes),
            ("VRAM_used_MiB", device.vram_used_bytes),
            ("VRAM_total_MiB", device.vram_total_bytes),
        ):
            if amount is not None:
                fields[label] = round(amount / 2**20, 1)
        # Project only fixed labels, even if an upstream source is malformed.
        top = sorted(
            (
                (rate, app, GPU_ENGINES[key])
                for app, rates in device.app_engine_percent.items()
                if app == UNKNOWN or app in GPU_APPS.values()
                for key, rate in rates.items()
                if key in engines and round(rate, 1) > 0
            ),
            reverse=True,
        )
        for rate, app, engine in top[:3]:
            fields[f"{app} · {engine}_%"] = round(rate, 1)
        if not top:
            fields["visible_apps"] = "no attributable activity"
    return fields


def gpu_evidence(service: MetricsService, now: datetime, *, local: bool) -> dict:
    sample = service.latest.gpu
    if not sample.value or not 0 <= (now - sample.measured_at).total_seconds() <= 8:
        return {}
    current = busiest(sample.value)
    if current is None:
        return {}
    evidence = {
        "gpu latest " + sample.measured_at.isoformat(timespec="seconds"): gpu_fields(
            current, local=local
        )
    }
    peak = current
    at = sample.measured_at
    for previous in service.recent_gpu:
        if not 0 <= (now - previous.measured_at).total_seconds() <= 30:
            continue
        candidate = busiest(previous.value)
        if candidate and candidate.usage_percent > peak.usage_percent:
            peak, at = candidate, previous.measured_at
    if peak is not current:
        seconds = round((sample.measured_at - at).total_seconds())
        label = f"gpu higher peak {seconds}s before latest at {at.isoformat(timespec='seconds')}"
        evidence[label] = gpu_fields(peak, local=local)
    return evidence


async def read(
    service: MetricsService, name: str, *, local: bool = False, question: str = ""
) -> dict:
    now = datetime.now(UTC)
    if name == "get_gpu_stats":
        return gpu_evidence(service, now, local=local)
    end = int(now.timestamp() * 1000)
    if name in {"get_running_services", "get_system_logs"}:
        logs = name == "get_system_logs"
        query = systemd.DiagnosticQuery(start=end - 3600000, end=end) if logs else None
        result = await asyncio.to_thread(systemd.execute, query)
        if result.status != "ok":
            return {}
        if logs:
            return summarize_journal(result, now, local=local)
        counts = {
            "active": sum(u.state == "active" for u in result.units),
            "failed": sum(u.state == "failed" for u in result.units),
        }
        if local:
            counts.update(details.services(result, question))
        return {
            now.isoformat(timespec="seconds"): counts
            | {"partial": result.limited or result.truncated}
        }
    if name == "get_performance_history":
        page = await service.history.page(end, end - 600000)
        rows = [r for r in page.rows if end - 600000 <= r.end_ms < end]
        if not page.available or not rows:
            return {}
        summary = {}
        for key in ("cpu", "ram", "swap", "disk"):
            rates = [v for r in rows if (v := getattr(r, key)) is not None]
            if rates:
                summary[key + "_min_max_%"] = [round(min(rates)), round(max(rates))]
        if not summary:
            return {}
        if local:
            summary.update(details.history(rows, page.alerts, now))
        at = datetime.fromtimestamp(rows[-1].end_ms / 1000, UTC)
        return {
            at.isoformat(timespec="seconds"): summary
            | {"window_minutes": 10, "gap": any(r.gap for r in rows)}
        }

    m = service.latest
    sources = {
        "get_cpu_usage": [("cpu", m.cpu, 5)],
        "get_cpu_temperature": [("cpu", m.sensors, 10)],
        "get_memory_info": [("ram", m.memory.ram, 5), ("swap", m.memory.swap, 5)],
        "get_disk_usage": [("root", m.disk, 40)],
        "get_network_stats": [("network", m.network, 5)],
        "get_battery_info": [("battery", m.batteries, 20)],
        "get_top_processes": [("processes", m.processes, 10)],
    }
    if local:
        sources["get_cpu_usage"].append(("processor", m.processor, 5))
        sources["get_cpu_temperature"] = [("cpu sensors", m.sensors, 10)]
        sources["get_disk_usage"].append(("SSD", m.drives, 5))
        sources["get_memory_info"].append(("modules", m.modules, 40))
    evidence = {}
    for label, sample, limit in sources[name]:
        if (
            sample.value is None
            or not 0 <= (now - sample.measured_at).total_seconds() <= limit
        ):
            continue
        if local and name == "get_top_processes":
            data = details.processes(sample.value, question)
        else:
            data = (
                {}
                if label in {"processor", "SSD", "modules"}
                else summarize(name, sample.value) or {}
            )
            if local:
                data.update(details.hardware(label, sample.value))
        if data:
            evidence[label + " " + sample.measured_at.isoformat(timespec="seconds")] = (
                data
            )
    return evidence
