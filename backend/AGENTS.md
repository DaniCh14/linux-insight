# Backend instructions

Read the [backend guide](README.md). Follow [collector guidance](app/collectors/AGENTS.md) for measurements and [AI guidance](app/ai/AGENTS.md) for diagnostics.

- Keep HTTP and WebSocket handlers thin. Validate inputs and outputs, map failures to stable public errors and avoid leaking internal paths or exception details.
- Put scheduling and shared state in services. Own sampler startup and cancellation in the backend lifecycle. Bound slow work and keep blocking calls off the event loop.
- Handle partial measurement failures without losing healthy fields. Preserve timestamps and availability across API boundaries.
- Limit queries and streams. Enforce loopback binding and explicit host and origin checks. Test rejected requests and disconnect cleanup.
- Keep SQLite operations in storage code. Parameterize queries, use short transactions and test restart and retention behavior when persistence is involved.
- Use uv with Python 3.12. Once configured, run Ruff and targeted Pytest checks, plus integration tests for affected routes or storage. Document reproducible commands in the backend guide.
