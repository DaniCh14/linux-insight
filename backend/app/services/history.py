import asyncio
import os
from collections import deque
from datetime import UTC, datetime
from statistics import fmean

from pydantic import TypeAdapter

from app.schemas.history import Aggregate, Alert, HistoryPage, Metric, Rule
from app.schemas.metrics import Capacity, Disk, Metrics
from app.storage.history import Archive


def usage(value: Capacity | None):
    if not value or not value.total_bytes:
        return None
    used = (
        value.used_bytes
        if isinstance(value, Disk)
        else value.total_bytes - value.available_bytes
    )
    return 100 * used / value.total_bytes


class Alerts:
    def __init__(self, rules: dict[Metric, Rule]):
        self.rules = rules
        self.since = {}
        self.next_allowed = {}
        self.events = deque(maxlen=20)

    def evaluate(
        self, key: Metric, value: float | None, measured_at: datetime, tick: float
    ):
        rule = self.rules.get(key)
        if not rule or value is None or value <= rule.threshold:
            self.since.pop(key, None)
            return
        start = self.since.setdefault(key, tick)
        if tick - start >= rule.duration and tick >= self.next_allowed.get(key, 0):
            self.events.appendleft(
                Alert(metric=key, measured_at=measured_at, value=value)
            )
            self.next_allowed[key] = tick + rule.cooldown


class History:
    def __init__(self):
        self.configured = True
        try:
            self.days = int(os.getenv("LINUX_INSIGHT_RETENTION_DAYS", "7"))
            if not 1 <= self.days <= 365:
                raise ValueError
        except ValueError:
            self.configured = False
            self.days = 7
        rules = {
            "cpu": Rule(threshold=90, duration=30, cooldown=300),
            "ram": Rule(threshold=85, duration=60, cooldown=300),
            "disk": Rule(threshold=95, duration=60, cooldown=300),
        }
        if (raw := os.getenv("LINUX_INSIGHT_ALERT_RULES")) is not None:
            try:
                rules = TypeAdapter(dict[Metric, Rule]).validate_json(raw)
            except ValueError:
                self.configured = False
        self.alerts = Alerts(rules)
        self.archive = Archive(self.days)
        self.pending = None
        self.available = True
        self.readers = asyncio.Semaphore(4)
        self.last = None
        self.disk_at = None
        self.gap = True
        self.values = {key: [] for key in ("cpu", "ram", "swap", "disk")}

    async def _write(self, now, row):
        self.available = await asyncio.to_thread(self.archive.write, now, row)
        if not self.available:
            self.gap = True

    def observe(self, sample: Metrics, tick: float, now: int):
        if self.last is None:
            self.pending = asyncio.create_task(self._write(now, None))
            self.deadline = tick + 10
        else:
            elapsed = now - self.last
            if elapsed <= 0 or elapsed > 2000:
                self.alerts.since.clear()
                self.values = {key: [] for key in self.values}
                self.gap = True
                self.deadline = tick + 10
        self.last = now
        if tick >= self.deadline:
            if self.pending.done():
                means = {k: fmean(v) if v else None for k, v in self.values.items()}
                row = Aggregate(end_ms=now, gap=self.gap, **means)
                self.gap = False
                self.pending = asyncio.create_task(self._write(now, row))
            else:
                self.gap = True
            self.deadline += 10
            for values in self.values.values():
                values.clear()

        cpu = sample.cpu.value
        for key, reading, value in (
            ("cpu", sample.cpu, cpu.usage_percent if cpu else None),
            ("ram", sample.memory.ram, usage(sample.memory.ram.value)),
            ("swap", sample.memory.swap, usage(sample.memory.swap.value)),
            ("disk", sample.disk, usage(sample.disk.value)),
        ):
            if value is not None:
                self.values[key].append(value)
            # A retained filesystem reading is not another observation.
            if key == "disk":
                if self.disk_at == reading.measured_at:
                    continue
                self.disk_at = reading.measured_at
            self.alerts.evaluate(key, value, reading.measured_at, tick)

    async def page(self, before: int, start: int | None = None) -> HistoryPage:
        now = int(datetime.now(UTC).timestamp() * 1000)
        rows = None
        if not self.readers.locked():
            async with self.readers:
                rows = await asyncio.to_thread(
                    self.archive.read, now, before or now + 1, start
                )
        limit = 60 if start is None else 360
        return HistoryPage(
            retention_days=self.days,
            configured=self.configured,
            rules=self.alerts.rules,
            alerts=list(self.alerts.events),
            available=self.available and rows is not None,
            rows=list(reversed((rows or [])[:limit])),
            older=rows[limit - 1].end_ms if rows and len(rows) > limit else None,
        )
