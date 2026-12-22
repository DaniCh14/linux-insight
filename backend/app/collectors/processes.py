import os
from time import monotonic

from . import hardware as hw
from .applications import desktop_names, executable
from .sample import read_sample


def identity(path):
    # comm can contain spaces and closing parentheses. Field 22 is starttime.
    return parse_stat((path / "stat").read_text(errors="replace"))


def parse_stat(raw):
    name, _, rest = raw.rpartition(")")
    parts = rest.split()
    return name.partition("(")[2], int(parts[19]), parts


def process_stat(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        # A single open pins the procfs inode for both the owner and the stat read.
        return os.fstat(fd).st_uid, parse_stat(
            os.read(fd, 8192).decode(errors="replace")
        )
    finally:
        os.close(fd)


def owned(path):
    ids = hw.fields(path / "status").get("Uid", "").split()
    uid = os.getuid()
    return uid != 0 and ids == [str(uid)] * 4 and int(path.name) not in (1, os.getpid())


def collect_processes(previous=None):
    def read():
        now = monotonic()
        baseline = previous.value if previous else None
        if baseline and now < baseline["refresh_names"]:
            labels = baseline["labels"]
            refresh_names = baseline["refresh_names"]
        else:
            labels = desktop_names()
            refresh_names = now + 60
        ticks = os.sysconf("SC_CLK_TCK")
        pages = os.sysconf("SC_PAGE_SIZE")
        uid = os.getuid()
        excluded = (1, os.getpid())
        rows = []
        times = {}
        root = str(hw.PROC) + "/"
        for entry in os.listdir(root):
            if not entry.isdigit():
                continue
            try:
                owner, (name, start, parts) = process_stat(root + entry + "/stat")
                if parts[0] in ("Z", "X"):
                    continue
                pid = int(entry)
                current = int(parts[11]) + int(parts[12])
                times[pid, start] = current
                before = baseline["times"].get((pid, start)) if baseline else None
                usage = None
                if before is not None and current >= before and now > baseline["time"]:
                    usage = 100 * (current - before) / ticks / (now - baseline["time"])
                binary = executable(hw.PROC / entry) if owner == uid else None
                key = (binary or "").casefold()
                application = (
                    labels.get(key)
                    or labels.get(key.removesuffix("-bin"))
                    or labels.get(name.casefold())
                )
                rows.append(
                    {
                        "pid": pid,
                        "executable": binary,
                        "application": application,
                        "start": start,
                        "name": name,
                        "owned": uid != 0 and pid not in excluded and owner == uid,
                        "cpu_percent": usage,
                        "rss_bytes": max(0, int(parts[21])) * pages,
                    }
                )
            except (OSError, ValueError, IndexError):
                continue
        return {
            "time": now,
            "times": times,
            "rows": rows,
            "labels": labels,
            "refresh_names": refresh_names,
        }

    return read_sample(read)
