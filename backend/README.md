# Linux Insight backend

The Python collectors read the local Linux system as the current user. Each call returns a UTC timestamp (`measured_at`), a typed `value` and an `error` field. An inaccessible source returns `None` for the value and either `access_denied` or `unavailable`. RAM and swap are independent reads.

## Development

Follow the [environment instructions](../README.md) to activate uv. From the project root, enter the backend and install the locked dependencies in `backend/.venv`. The first sync needs internet access or a populated uv cache.

```bash
cd backend
uv sync --locked --python 3.12
uv run --locked ruff check app tests
uv run --locked ruff format --check app tests
uv run --locked pytest -q
```

## Read a live sample

Run this example from `backend/` after setup. The caller waits between samples so each collector can be used independently of a scheduler.

```bash
uv run --offline --locked python - <<'PY'
from time import sleep

from app.collectors.cpu import collect_cpu
from app.collectors.disk import collect_disk
from app.collectors.memory import collect_memory, collect_swap
from app.collectors.network import collect_network

cpu = collect_cpu()
network = collect_network()
sleep(1)
print(collect_cpu(cpu))
print(collect_network(network))
print(collect_memory())
print(collect_swap())
print(collect_disk("/"))
PY
```

Pass the most recent sample to the next CPU or network call. The first read has status `warming_up`. A decreasing counter produces `counter_reset` and an unusable time interval produces `invalid_interval`. In each case the derived value is `None` and the new counters can serve as the next baseline. A measured zero has status `ok`.

CPU usage spans 0–100% across all logical CPUs combined. It divides the change in busy CPU time by the change in total CPU time. I/O wait counts as idle and guest time is already included in user and nice time. Network rates use elapsed monotonic seconds and include loopback as its own interface. A disappeared interface drops out of the result. A new interface starts with its own baseline.

## Data sources and checks

| Source | Intended measurement | Local cross-check |
| --- | --- | --- |
| psutil and `/proc/stat` | CPU utilization over a measured interval | Compare counter changes over the same interval |
| psutil and `/proc/meminfo` | Total and available RAM, total and free swap | Multiply `MemTotal`, `MemAvailable`, `SwapTotal` and `SwapFree` by 1024 |
| Mounted filesystem statistics | Capacity and available space | Compare the same mount with `df -B1` |
| Interface counters | Received and transmitted bytes per second | Compare two readings of the same interface in `/proc/net/dev` |

Disk usage defaults to the filesystem containing `/`. Pass a path on another mount to inspect it. Reserved blocks can make total space larger than used plus user-available space. Live readings may differ slightly with timing. Compare the same interval and units when checking results.

The [architecture](../docs/ARCHITECTURE.md) describes the planned API and ownership of data. Read [backend instructions](AGENTS.md) before introducing a new runtime dependency.
