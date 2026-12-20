# Linux Insight backend

Python owns Linux access, measurement semantics, persistence and optional diagnostics. The first deliverable is an importable set of CPU, memory, storage and network collectors.

## Development

Follow the [environment instructions](../README.md) and check that uv resolves Python 3.12. Stage 1 introduces the Python project manifest, uv lockfile, psutil, Ruff and Pytest. Record the working setup and test commands here with that change. Stage 2 introduces the FastAPI entry point.

## Data sources and checks

| Source | Intended measurement | Local cross-check |
| --- | --- | --- |
| psutil and `/proc/stat` | CPU utilization over a measured interval | Compare counter changes over the same interval |
| psutil and `/proc/meminfo` | Total and available RAM, swap | Compare byte values after converting units |
| Mounted filesystem statistics | Capacity and available space | Compare the same mount with `df -B1` |
| Interface counters | Received and transmitted bytes per second | Compare two readings of the same interface in `/proc/net/dev` |

Live samples may differ slightly when collected at different times. Record the interval and units when reporting results. Keep synthetic edge cases in tests and run a separate unprivileged smoke check on Linux.

The [architecture](../docs/ARCHITECTURE.md) describes the planned API and ownership of data. Read [backend instructions](AGENTS.md) before introducing a new runtime dependency.
