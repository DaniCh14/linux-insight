from dataclasses import dataclass

import psutil

from .sample import Sample, read_sample


@dataclass(frozen=True)
class Memory:
    total_bytes: int
    available_bytes: int


def collect_memory() -> Sample[Memory]:
    """Available RAM includes memory the kernel can reclaim."""

    def read() -> Memory:
        ram = psutil.virtual_memory()
        return Memory(ram.total, ram.available)

    return read_sample(read)


def collect_swap() -> Sample[Memory]:
    def read() -> Memory:
        swap = psutil.swap_memory()
        return Memory(swap.total, swap.free)

    return read_sample(read)
