"""Optional, one-time inventory. Discard all identifiers and driver output."""

import re
from subprocess import DEVNULL, PIPE, TimeoutExpired, run

from .sample import read_sample


def intel_heap(output: str) -> int:
    sizes = []
    for device in re.split(r"^GPU\d+:\s*$", output, flags=re.MULTILINE)[1:]:
        if "PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU" not in device or not re.search(
            r"vendorID\s*=\s*0x8086\b", device
        ):
            continue
        sizes.extend(
            int(x)
            for x in re.findall(r"memoryHeaps\[\d+\]:\s*size\s*=\s*(\d+)", device)
        )
    # Do not combine pools or guess which of several devices is displayed.
    if len(sizes) != 1 or not sizes[0]:
        raise OSError
    return sizes[0]


def collect_heap():
    def read():
        try:
            result = run(
                ["/usr/bin/vulkaninfo", "--text"],
                stdin=DEVNULL,
                stdout=PIPE,
                stderr=DEVNULL,
                timeout=6,
                check=False,
            )
        except TimeoutExpired as exc:
            raise OSError from exc
        if result.returncode:
            raise OSError
        return intel_heap(result.stdout.decode(errors="replace"))

    return read_sample(read)
