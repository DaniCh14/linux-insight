import os
from time import monotonic

from . import hardware as hw
from .sample import read_sample


def identity(path):
    # comm can contain spaces and closing parentheses. Field 22 is starttime.
    raw = (path / "stat").read_text(errors="replace")
    name, _, rest = raw.rpartition(")")
    parts = rest.split()
    return name.partition("(")[2], int(parts[19]), parts


def owner_uid(path):
    return path.stat().st_uid


def owned(path):
    ids = hw.fields(path / "status").get("Uid", "").split()
    uid = os.getuid()
    return uid != 0 and ids == [str(uid)] * 4 and int(path.name) not in (1, os.getpid())


def collect_processes(previous=None):
    def read():
        now = monotonic()
        baseline = previous.value if previous else None
        ticks = os.sysconf("SC_CLK_TCK")
        pages = os.sysconf("SC_PAGE_SIZE")
        uid = os.getuid()
        excluded = (1, os.getpid())
        rows = []
        times = {}
        for path in hw.entries(hw.PROC, "[0-9]*"):
            try:
                name, start, parts = identity(path)
                if parts[0] in ("Z", "X"):
                    continue
                pid = int(path.name)
                current = int(parts[11]) + int(parts[12])
                times[pid, start] = current
                before = baseline["times"].get((pid, start)) if baseline else None
                usage = None
                if before is not None and current >= before and now > baseline["time"]:
                    usage = 100 * (current - before) / ticks / (now - baseline["time"])
                rows.append(
                    {
                        "pid": pid,
                        "start": start,
                        "name": name,
                        "owned": uid != 0
                        and pid not in excluded
                        and owner_uid(path) == uid,
                        "cpu_percent": usage,
                        "rss_bytes": max(0, int(parts[21])) * pages,
                    }
                )
            except (OSError, ValueError, IndexError):
                continue
        return {"time": now, "times": times, "rows": rows}

    return read_sample(read)
