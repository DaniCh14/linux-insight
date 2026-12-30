import asyncio
from collections import deque
from collections.abc import Callable
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime

from pydantic import TypeAdapter

from app.collectors.cpu import collect_cpu
from app.collectors.disk import collect_disk
from app.collectors.gpu import collect_gpu
from app.collectors.hardware import (
    collect_batteries,
    collect_cores,
    collect_drives,
    collect_modules,
    collect_sensors,
)
from app.collectors.memory import collect_memory, collect_swap
from app.collectors.network import collect_network
from app.collectors.processes import collect_processes
from app.collectors.vulkan import collect_heap
from app.schemas.details import (
    Battery,
    Drives,
    Graphics,
    Module,
    Processes,
    Processor,
    Sensor,
)
from app.schemas.metrics import Capacity, Cpu, Disk, Failure, Metrics, Network, Reading
from app.services.history import History


class Source:
    """Allow at most one outstanding worker per source, even after timeout."""

    def __init__(self, read: Callable, model: type, *, rate=False):
        self.read = read
        self.adapter = TypeAdapter(Reading[model] | Failure)
        self.rate = rate
        self.previous = None
        self.pending = None

    async def sample(self):
        if self.pending is None or self.pending.done():
            args = (self.previous,) if self.rate else ()
            self.pending = asyncio.create_task(asyncio.to_thread(self.read, *args))
            self.pending.add_done_callback(self._consume_error)
            # Isolate even unexpected collector failures without leaking details.
            with suppress(Exception):
                async with asyncio.timeout(0.5):
                    raw = await asyncio.shield(self.pending)
                    result = self.adapter.validate_python(raw)
                    self.previous = raw
                    return result
        self.previous = None
        return Failure(measured_at=datetime.now(UTC), value=None, error="unavailable")

    @staticmethod
    def _consume_error(task):
        # A timed-out worker may still finish with an exception.
        if not task.cancelled():
            task.exception()


class MetricsService:
    def __init__(self):
        self.cpu = Source(collect_cpu, Cpu, rate=True)
        self.ram = Source(collect_memory, Capacity)
        self.swap = Source(collect_swap, Capacity)
        self.network = Source(collect_network, Network, rate=True)
        self.disk = Source(collect_disk, Disk)
        self.extra = {
            "modules": (30, Source(collect_modules, list[Module])),
            "processor": (1, Source(collect_cores, Processor, rate=True)),
            "drives": (1, Source(collect_drives, Drives, rate=True)),
            "gpu": (2, Source(collect_gpu, Graphics, rate=True)),
            "sensors": (3, Source(collect_sensors, list[Sensor])),
            "processes": (3, Source(collect_processes, Processes, rate=True)),
            "batteries": (10, Source(collect_batteries, list[Battery])),
        }
        self.heap = Failure(
            measured_at=datetime.now(UTC), value=None, error="unavailable"
        )
        self.due = {}
        self.latest: Metrics
        self.changed = asyncio.Event()
        self.clients = 0
        self.history = History()
        self.recent_gpu: deque[Reading[Graphics]] = deque(maxlen=16)

    async def sample(self, *, refresh_disk: bool):
        now = asyncio.get_running_loop().time()
        sources = {
            "cpu": self.cpu,
            "ram": self.ram,
            "swap": self.swap,
            "network": self.network,
        }
        retained = {}
        if refresh_disk or not hasattr(self, "latest"):
            sources["disk"] = self.disk
        else:
            retained["disk"] = self.latest.disk
        for key, (interval, source) in self.extra.items():
            if interval == 1 or now >= self.due.get(key, 0) - 0.05:
                self.due[key] = now + interval
                sources[key] = source
            else:
                retained[key] = getattr(self.latest, key)
        # Short procfs reads contend heavily when many threads enter Python
        # together. Give each a small head start, overlapping slow workers.
        tasks = {}
        async with asyncio.TaskGroup() as group:
            for name, source in sources.items():
                task = group.create_task(source.sample())
                tasks[name] = task
                await asyncio.wait([task], timeout=0.008)
        results = {name: task.result() for name, task in tasks.items()}
        memory = {"ram": results.pop("ram"), "swap": results.pop("swap")}
        self.latest = Metrics(
            vulkan_heap_bytes=self.heap, memory=memory, **results, **retained
        )
        gpu = self.latest.gpu
        if "gpu" in sources and isinstance(gpu, Reading):
            if self.recent_gpu and gpu.measured_at <= self.recent_gpu[-1].measured_at:
                self.recent_gpu.clear()
            self.recent_gpu.append(gpu)
        self.history.observe(
            self.latest, now, int(datetime.now(UTC).timestamp() * 1000)
        )
        self.changed.set()
        self.changed = asyncio.Event()

    async def _run(self, start: float):
        clock = asyncio.get_running_loop().time
        deadline = start + 1
        disk_due = start + 30
        while True:
            await asyncio.sleep(max(0, deadline - clock()))
            refresh_disk = deadline >= disk_due
            if refresh_disk:
                disk_due = deadline + 30
            await self.sample(refresh_disk=refresh_disk)
            deadline += max(1, int(clock() - deadline) + 1)

    async def _inventory(self):
        with suppress(Exception):
            sample = await asyncio.to_thread(collect_heap)
            self.heap = TypeAdapter(
                Metrics.model_fields["vulkan_heap_bytes"].annotation
            ).validate_python(sample)

    @asynccontextmanager
    async def lifespan(self, app):
        start = asyncio.get_running_loop().time()
        await self.sample(refresh_disk=True)
        task = asyncio.create_task(self._run(start))
        inventory = asyncio.create_task(self._inventory())
        try:
            yield
        finally:
            task.cancel()
            inventory.cancel()
            await asyncio.gather(task, inventory, return_exceptions=True)
            if self.history.pending:
                await asyncio.wait([self.history.pending], timeout=1)
