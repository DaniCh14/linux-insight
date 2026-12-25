"""Project shared readings into a closed vocabulary of diagnostic summaries."""

import asyncio
import re
import unicodedata
from datetime import UTC, datetime
from typing import NamedTuple

from app.services import systemd
from app.services.history import usage
from app.services.metrics import MetricsService

TOPICS = {
    "get_cpu_usage": "cpu procesor procesorul procesorului processor",
    "get_cpu_temperature": "temperatura temperaturi temperature thermal hot incalzeste overheating",
    "get_memory_info": "ram swap memory memoria memorie memoriei",
    "get_gpu_stats": "gpu graphics grafica video",
    "get_top_processes": "proces procese procesele process processes apps aplicatii aplicatie consumes consuma",
    "get_disk_usage": "disk disc discul ssd storage spatiu filesystem",
    "get_network_stats": "network traffic internet retea reteaua trafic wifi",
    "get_battery_info": "battery baterie bateria charge autonomy autonomie",
    "get_system_logs": "warnings errors erori avertismente journal jurnal log logs loguri",
    "get_running_services": "services service servicii serviciile systemd",
    "get_performance_history": "history istoric trend recent earlier recentul evolutie",
}


class Intent(NamedTuple):
    topics: list[str]
    prompt: str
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


def intent(question: str) -> Intent:
    normalized = unicodedata.normalize("NFD", question.lower())
    words = set(
        re.findall(
            "[a-z]+", "".join(c for c in normalized if not unicodedata.combining(c))
        )
    )
    topics = [name for name, keys in TOPICS.items() if words.intersection(keys.split())]
    if "get_cpu_temperature" in topics and not words.intersection(
        {"usage", "utilizare", "load"}
    ):
        topics = [name for name in topics if name != "get_cpu_usage"]
    language = (
        "English"
        if words.intersection(
            [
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
            ]
        )
        else "Romanian"
    )
    if words.intersection({"de", "ce", "cum", "care", "este", "mele", "meu", "cat"}):
        language = "Romanian"
    if not topics and model_latency(words):
        first = words.intersection({"first", "initial", "prima", "primul"})
        question = (
            "Can the first question to the model take longer than subsequent questions, and why?"
            if first
            else "What affects how quickly the local model answers?"
        )
        return Intent(
            [],
            f"{language}. {question}\n"
            "Ollama loads the model into memory if it is not already resident. "
            "Later requests can reuse it until it is unloaded. Generating longer answers "
            "also takes time. No timing or load state was measured. "
            "Suggest comparing two identical short requests to the same model.",
            0.0 if "json" in words else 0.65,
            explanation=True,
        )
    if not topics and words.intersection({"slow", "lent", "incet", "lag", "blocheaza"}):
        topics = [
            "get_cpu_usage",
            "get_memory_info",
            "get_top_processes",
            "get_performance_history",
        ]
    goal = (
        "explain possible causes"
        if words.intersection({"why", "ce", "cause", "slow", "lent"})
        else "assess current state"
    )
    # Explicit technical requests take precedence over conversational wording.
    technical = "get_system_logs" in topics or words.intersection(
        {
            "json",
            "log",
            "loguri",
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
    temperature = 0.0
    if not technical:
        if words.intersection(
            {
                "brainstorm",
                "brainstorming",
                "ideas",
                "idei",
                "creative",
                "creativ",
                "creativitate",
            }
        ):
            goal = "suggest alternative read-only checks based on the evidence"
            temperature = 0.9
        elif words.intersection(
            {
                "explain",
                "explanation",
                "explica",
                "explicatii",
                "explicatie",
                "chat",
                "discutam",
                "talk",
            }
        ):
            goal = "explain the meaning of the observed metrics in simple terms"
            temperature = 0.65
    return Intent(
        topics[:5],
        f"{language}. {goal}. Topics: {', '.join(topics[:5])}",
        temperature,
    )


def summarize(name, value):
    match name:
        case "get_cpu_usage":
            if value.usage_percent is not None:
                return {"busy_%": round(value.usage_percent)}
        case "get_disk_usage" | "get_memory_info":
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
        case "get_gpu_stats":
            rates = [
                g.usage_percent
                for g in value.devices.values()
                if g.usage_percent is not None
            ]
            if rates:
                return {"max_busy_%": round(max(rates))}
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


async def read(service: MetricsService, name: str) -> dict:
    now = datetime.now(UTC)
    end = int(now.timestamp() * 1000)
    if name in {"get_running_services", "get_system_logs"}:
        logs = name == "get_system_logs"
        query = (
            systemd.Query(start=end - 3600000, end=end, priority=4) if logs else None
        )
        result = await asyncio.to_thread(systemd.execute, query)
        if result.status != "ok":
            return {}
        counts = (
            {"warnings_or_worse_last_hour": len(result.entries)}
            if logs
            else {
                "active": sum(u.state == "active" for u in result.units),
                "failed": sum(u.state == "failed" for u in result.units),
            }
        )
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
        "get_gpu_stats": [("gpu", m.gpu, 8)],
        "get_top_processes": [("processes", m.processes, 10)],
    }
    evidence = {}
    for label, sample, limit in sources[name]:
        if (
            sample.value is not None
            and 0 <= (now - sample.measured_at).total_seconds() <= limit
            and (data := summarize(name, sample.value))
        ):
            evidence[label + " " + sample.measured_at.isoformat(timespec="seconds")] = (
                data
            )
    return evidence
