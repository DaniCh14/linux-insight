# Architecture decision log

The [delivery plan](PLAN.md) tracks implementation and verification. When a decision changes, append its replacement and identify the superseded entry.

## Initial design

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D01 | Use a monorepo and modular monolith for a single laptop | One backend keeps deployment simple. Enforce boundaries through imports and tests |
| D02 | Build the dashboard with React, TypeScript, Vite and Tailwind CSS | Typed components and rapid iteration require a separate frontend build. Start with Recharts and measure rendering cost |
| D03 | Use Python 3.12, FastAPI, psutil and native Linux interfaces | Python supports rapid collector development. Profile hot paths before considering Rust |
| D04 | Use Node.js 24 LTS for frontend tooling | The original system Node.js 18 is too old for the selected Vite tooling. Select Node locally to protect other projects |
| D05 | Manage dependencies with uv and npm | Separate lockfiles match the two ecosystems. Add Ruff, Pytest, ESLint and Vitest alongside the code they check |
| D06 | Use REST for queries and WebSockets for streaming | Bidirectional communication allows future subscription changes. It requires reconnect logic, bounded queues and origin validation |
| D07 | Persist aggregates in SQLite with seven-day retention by default | Embedded storage avoids a database daemon. Serialize writes and measure retention costs |
| D08 | Use one optional diagnostic agent with read-only tools and selectable inference | Ollama is local. Gemini requires explicit selection and a backend credential. Select and filter evidence before inference to avoid sampling the model’s own startup load. No automatic cloud fallback |
| D09 | Start in a local browser and defer Tauri packaging | This shortens the initial feedback cycle. Desktop distribution must later manage the Python process lifecycle |
| D10 | Use scoped Codex instructions and add skills and reviewers as patterns emerge | Smaller local instructions require explicit discovery when working from the project root |
| D11 | Use short-lived Git branches and Conventional Commits | Small changes aid review. Require explicit permission before publishing or merging into main |
| D12 | Target a private GitHub repository named `DaniCh14/linux-insight` | Remote creation requires separate confirmation. Local history can progress independently |

## Stage 1 — Linux collectors

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D13 | Keep collection independent of scheduling. The caller passes the previous CPU and network samples into each read | Collectors can run offline and return immediately after reading the source. Callers must retain a baseline and schedule the next read |
| D14 | Return a typed `Sample` with a UTC timestamp and a value or a source error. Read RAM and swap independently | A failed source leaves other readings usable. Consumers must handle `access_denied` and `unavailable` without exposing system paths |
| D15 | Preserve raw counters and report `warming_up`, `counter_reset` or `invalid_interval` when a rate cannot be computed | A missing rate stays distinct from a measured zero. The next interval can use the current counters as its baseline |
| D16 | Compute aggregate CPU usage from busy and total CPU time deltas across all logical CPUs. Count I/O wait as idle and guest time once | The result stays on a 0–100% scale for the whole machine. Per-core load requires separate readings |
| D17 | Compute receive and transmit rates in bytes per second from raw per-interface counters and monotonic elapsed time | Wall-clock adjustments cannot distort rates. New or returning interfaces need a fresh baseline. Consumers can identify loopback traffic separately |

## Stage 2 — Local API

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D18 | Read on demand and share CPU and network baselines across routes within one application | Every request can advance the baseline. Stage 4 will introduce a common sampling cadence |
| D19 | Return HTTP 200 for a valid measurement report with source errors and validate each reading separately | Clients inspect each source for availability. The health endpoint reports server liveness only |
| D20 | Refine D11 by using one branch per approved stage, starting from an up-to-date `main` | Keep related work together and use atomic Conventional Commits for individual changes. Publication and merge still require explicit approval |

## Stage 4 — Live monitoring

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D21 | Supersede D18 with a per-process sampler and a single latest snapshot for HTTP and WebSocket clients | Clients share the same intervals and baselines. Slow readers can skip updates. Collection continues while the API runs without viewers |
| D22 | Connect directly from the two loopback Vite origins and retain up to 60 chart entries per dashboard | Recovery needs no replay endpoint. Interruptions appear as gaps and reloading clears history |

## Stage 5 — Dashboard and controls

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D23 | Refine D02 and D22 with accessible SVG charts and a per-tab display interval | One socket continues to receive every update. Only chart inputs enter the bounded history. The client owns keyboard inspection and gap rendering |
| D24 | Limit manual signals to a terminal capability and an instance-checked pidfd | Headless monitoring works without the code. Each action needs confirmation. No AI or automation integration is provided |
| D25 | Separate DRM client accounting, dedicated capacity and the optional Vulkan heap | Incomplete driver data remains explicit. The heap is neither a reservation nor a guaranteed allocation |
| D26 | Supersede D24's terminal code with same-user Linux socket checks and dashboard confirmation | Headless launch supports manual controls. Trust is scoped to the local account. Missing socket ownership information blocks signals. The pidfd and target checks remain in place |
