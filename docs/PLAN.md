# Delivery plan

Work through one approved stage at a time. Each stage requires a review of the diff, updated documentation, actual verification results and remaining limitations. A completed stage does not authorize implementation of the next one.

## Foundation

- **0 — Project foundation** (merged in PR #1). Initialize Git locally, select tools, document the product, architecture and decisions, and establish scoped Codex guidance. Verify version selection, links, instruction coverage, ignore rules and the absence of credentials in the example configuration.

## MVP 1 — Local system monitor

| Stage | Deliverable | Acceptance criteria |
| --- | --- | --- |
| 1 (complete locally) | CPU, memory, filesystem and network collectors | Pytest covers units, baselines, counter resets and inaccessible sources. Real measurements are cross-checked on Linux without root, a server or AI |
| 2 | FastAPI health and metric routes | Loopback API validates responses, exposes OpenAPI and passes integration tests for successful and partial reads |
| 3 | React dashboard | Real data, loading and offline states are visible. Type checks, production build and relevant Vitest tests pass |
| 4 | Shared sampler and live charts | Multiple clients reuse samples. Reconnect and bounded history work. Record a 30-minute run against the [performance targets](PRD.md) |
| 5 | Processes, Intel GPU, sensors and battery | Sorting works, disappearing processes are handled, sensors are discovered dynamically and unsupported readings are labeled |

## MVP 2 — Diagnostics

| Stage | Deliverable | Acceptance criteria |
| --- | --- | --- |
| 6 | SQLite history and alerts | Aggregates survive restart. Retention expires old rows. Threshold duration and cooldown are tested |
| 7 | Service and journal inspection | Unprivileged queries respect time and size limits. Permission failures and privacy filtering are covered |
| 8 | Conversational diagnosis | Evaluations cover tool selection, missing evidence, injected instructions, budgets and privacy. Verify tool activity in the UI and continued monitoring during provider failure |

## Desktop release

- **9 — Tauri integration.** Package the frontend and backend, verify startup and shutdown, and test installation and launch on a clean compatible Linux environment.

## Verification record

### Stage 0 — 2026-12-20

- Ran the README environment commands on Linux Mint. Verified Git 2.43.0, Python 3.12.3, uv 0.14.0, Node.js 24.24.0 and npm 11.21.3. The user-local toolchain requires the shell activation step.
- Verified all 37 local links in 12 Markdown documents and checked the four module instruction paths. These were static checks of the files and their hierarchy.
- Verified 19 excluded and 10 versioned example paths with Git. Checked loopback defaults, disabled AI and tracing, and an empty API key in the configuration example.
- Confirmed GitHub identity through the CLI. Published the foundation to the private repository and merged PR #1 after approval.

### Stage 1 — 2026-12-20

- Installed the locked backend environment with Python 3.12.3 and psutil 7.2.2. The lockfile check, Ruff lint and formatting checks passed. Pytest passed all 27 cases.
- Ran a separate unprivileged Linux check offline. Over approximately one second, aggregate CPU usage agreed with the independent tick calculation from `/proc/stat` within 0.5 percentage points. RAM and swap matched `/proc/meminfo` and root filesystem values matched `df -B1` in the check.
- Compared both directions on two interfaces with bracketing reads of `/proc/net/dev`, including a nonzero loopback transfer. Verified that a missing filesystem path reports `unavailable`.
- This check covers the current laptop and a short interval. The shared sampler, API, browser integration and 30-minute performance measurements belong to later stages.
