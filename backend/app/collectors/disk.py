from dataclasses import dataclass
from os import PathLike

import psutil

from .sample import Sample, read_sample


@dataclass(frozen=True)
class DiskUsage:
    total_bytes: int
    used_bytes: int
    available_bytes: int


def collect_disk(path: str | PathLike[str] = "/") -> Sample[DiskUsage]:
    """Measure the filesystem containing path, including user-available space."""

    def read() -> DiskUsage:
        usage = psutil.disk_usage(path)
        return DiskUsage(usage.total, usage.used, usage.free)

    return read_sample(read)
