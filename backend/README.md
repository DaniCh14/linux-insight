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

## Run the local API

From `backend/`, start one FastAPI process with Uvicorn after the locked sync. Pydantic validates responses. HTTPX2 supports the test client.

```bash
uv run --offline --locked python -m app.api.main
```

Open `http://127.0.0.1:8000/api/v1/health` in a browser. Use these GET paths on the same origin. Stop the process with Ctrl+C.

| Path | Response |
| --- | --- |
| `/api/v1/health` | Server liveness (`{"status":"ok"}`) independent of collector availability |
| `/api/v1/metrics` | Object with `cpu`, `memory`, `disk` and `network` matching the individual responses |
| `/api/v1/metrics/cpu` | Aggregate CPU sample with cumulative busy and idle seconds and usage percent |
| `/api/v1/metrics/memory` | Independent `ram` and `swap` samples in bytes |
| `/api/v1/metrics/disk` | Root filesystem sample in bytes |
| `/api/v1/metrics/network` | Interface map under `value.interfaces` with byte counters and rates in bytes per second |
| `/openapi.json` | Machine-readable schema available offline |

Each source retains its UTC timestamp. Source failures return HTTP 200 with a null value and a source error. Other samples remain usable. The server takes an initial sample at startup, then updates CPU, RAM, swap and network every second. Disk updates every 30 seconds and retains its own timestamp between reads. Every HTTP route reads the latest validated snapshot. Requests never advance the rate baselines. Restarting clears them.

### Live stream

Connect to `ws://127.0.0.1:8000/api/v1/metrics/live` for the latest snapshot immediately and subsequent updates as JSON text in the aggregate HTTP format. The server requires exactly one allowed Origin (the matching HTTP host or `http://127.0.0.1` on port 5173 or 4173), an allowed Host and no query. Up to 16 clients may subscribe. Sending application data closes the connection. A slow sender skips intermediate snapshots and has a five-second send timeout.

A failed, invalid or timed-out collector produces a source error. Each collector has a 500 ms wait budget and at most one outstanding worker. Python cannot interrupt a blocked system call. Until it finishes, that source stays unavailable and other sources continue updating.

### HTTP access

The launcher binds to `127.0.0.1:8000` with fixed defaults. Requests must use that host or `localhost:8000` and any Origin must match the HTTP host exactly. Invalid hosts or origins return 403. Query parameters return 400. Unexpected HTTP handler errors return 500 with `internal_error`. Local processes can read the API without credentials.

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

The [architecture](../docs/ARCHITECTURE.md) describes the API and ownership of data. Read [backend instructions](AGENTS.md) before introducing a new runtime dependency.
