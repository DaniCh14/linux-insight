from threading import Lock

from app.collectors.cpu import CpuStats, collect_cpu
from app.collectors.disk import collect_disk
from app.collectors.memory import collect_memory, collect_swap
from app.collectors.network import NetworkStats, collect_network
from app.collectors.sample import Sample


class MetricsService:
    """Serialize each counter read with its baseline update across HTTP routes."""

    def __init__(self):
        self._cpu_lock = Lock()
        self._network_lock = Lock()
        self._cpu: Sample[CpuStats] | None = None
        self._network: Sample[NetworkStats] | None = None

    def cpu(self):
        with self._cpu_lock:
            self._cpu = collect_cpu(self._cpu)
            return self._cpu

    def network(self):
        with self._network_lock:
            self._network = collect_network(self._network)
            return self._network

    def memory(self):
        return {"ram": collect_memory(), "swap": collect_swap()}

    def disk(self):
        return collect_disk()

    def snapshot(self):
        return {
            "cpu": self.cpu(),
            "memory": self.memory(),
            "disk": self.disk(),
            "network": self.network(),
        }
