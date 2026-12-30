# Architecture

## Runtime boundaries

The target is a modular monolith with one local Python backend and a React browser client. This document describes the intended design. The [plan](PLAN.md) tracks delivered behavior.

```text
Linux sources -> collectors -> monitoring service -> latest snapshot
                                                      |-> HTTP and WebSocket -> dashboard
                                                      |-> history service -> SQLite
                                                      |-> alert rules
                                                      |-> diagnostic tools
Browser question -> chat route -> single agent <-> filtered tool results
                                      |
                                      +-> local Ollama or Google Gemini (opt-in)
```

| Workspace | Responsibility |
| --- | --- |
| `frontend/` | Browser rendering, navigation, charts and transport clients |
| `backend/app/collectors/` | Read-only Linux measurements from psutil, procfs, sysfs and available system interfaces |
| `backend/app/schemas/` | Contracts for validated responses, units and status |
| `backend/app/services/` | Sampling, current state, history aggregation and alert evaluation |
| `backend/app/storage/` | SQLite schema, transactions, queries and retention |
| `backend/app/api/` | HTTP and WebSocket transport, validation and error mapping |
| `backend/app/ai/` | Single diagnostic agent, function tools, prompt and privacy filters |
| `backend/tests/` | Deterministic unit tests and Linux/API integration tests |
| `backend/tests/test_diagnosis.py` | Scenarios for tool choice, grounded conclusions and privacy |
| `scripts/` | Repeatable development and verification commands |
| `.codex/agents/` and `.agents/skills/` | Development reviews and reusable Codex workflows |

Add each directory when its first concrete file is needed. Collectors are independent of FastAPI, SQLite and Ollama. Both API routes and diagnostic tools use the same services. The monitoring path must start without loading AI credentials or requiring network access.

## Sampling and transport

Stage 1 exposes Python functions in `backend/app/collectors/`. Each read returns a [timestamped sample](../backend/app/collectors/sample.py) with a value or a source error. Callers pass the previous CPU and network samples to compute the next percentages and rates. A missing baseline affects the derived fields while the current counters remain available. The [backend guide](../backend/README.md) documents the contract and a runnable example.

Stage 4 replaces the request-driven sampler and manual dashboard refresh. Each FastAPI process owns one sampler for its lifetime. A monotonic schedule drives concurrent worker reads. Each source produces a timestamped measurement with explicit units and availability. The backend validates individual sources before publishing one complete snapshot. HTTP readers and WebSocket clients share it. Health checks bypass collection. Use elapsed monotonic time for rate calculations and UTC timestamps for display and storage.

| Data | Initial interval |
| --- | --- |
| CPU, RAM, swap, network, per-core counters and drive throughput | 1 second |
| GPU | 2 seconds |
| Processes and temperatures | 3 seconds |
| Battery and persisted aggregates | 10 seconds |
| Filesystem capacity and memory modules | 30 seconds |
| Services and logs | On demand |

A rate needs a baseline and a later sample. Report warm-up and counter resets explicitly. Preserve the age of slower metrics when combining readings. Keep slow work off the API event loop. A failed source affects only its own fields.

The first HTTP routes are `GET /api/v1/health`, `GET /api/v1/metrics` and individual metric routes under `/api/v1/metrics/` for `cpu`, `memory`, `disk` and `network`. The read-only WebSocket at `/api/v1/metrics/live` sends the current snapshot upon connection. Each sender waits on a shared change event and picks up the newest snapshot after sending, without a per-client backlog.

The dashboard connects directly from the two allowed Vite origins to the loopback WebSocket. A single hook manages validation through the API client, stale detection, exponential reconnect delays and up to 60 chart entries for accessible SVG charts. The [frontend guide](../frontend/README.md) explains the gap rules. The [backend guide](../backend/README.md) describes transport and worker limits.

Bind to loopback, restrict hosts and browser origins, validate WebSocket handshakes and enforce local access controls before exposing private data or billable operations. Keep request sizes, history ranges and log results bounded.

Stage 5 keeps refresh preferences in each tab and samples independently of those preferences. A separate bounded startup probe reads the optional Intel Vulkan heap. The process control POST requires a confirmed selection, an exact dashboard origin and matching Linux socket ownership for the client and dashboard listener. No interactive terminal is required. The backend checks instance identity and ownership before signalling through a Linux pidfd. The stream and diagnostic tools remain read-only. Application labels accompany each process in the snapshot. A separate same-user POST searches X11 window metadata and MPRIS web hostnames on demand and returns matching process identities with the source type. A title match cannot establish tab-level resource usage or authorize a signal.

The [optional Firefox extension](../firefox-tabs/README.md) renders individual tabs inside a closed shadow root on the local dashboard. A trusted click and browser confirmation initiate an extension-only tab action. The background script checks the sender and revalidates the selected tab. The dashboard supplies live user-owned Firefox content process readings to the extension. Manual links and pasted Firefox site labels bind tabs to a PID and process start time for display only. Matching runs inside the extension. Linked tabs sharing a PID repeat the process totals and carry a shared label. An optional [session bridge](../backend/README.md#firefox-tab-estimates) reads the Firefox tab manager over AT-SPI on demand. Only the extension compares the nonce-bound title hashes to web tabs. Manual links take precedence over browser estimates. No tab removal route exists in the backend.

## Service inspection and controls

Stage 7 uses private dashboard POSTs with the same local origin and socket checks as process control. Worker threads run fixed command argument lists with bounded concurrency, time and output. The inventory and filtered journal are independent of sampling and storage. The dashboard requests fixed journal categories when a service or alert detail is expanded and displays priorities 0–4 inline.

The manual control route checks the confirmation flag, operation, eligible system unit and canonical identity before asking systemd to perform an action as the current user. System authorization stays with Polkit. This trusts the local account and its software. A confirmation flag records the dashboard decision but cannot prove a human clicked. No control route is registered as a diagnostic tool.

## Local history and alerts

Store aggregates in SQLite under the user's local data directory, outside the checkout. Use a single writer and short transactions. Apply retention to old aggregates. Show gaps when collection stops or storage fails. Evaluate alert duration and cooldown locally, independently of model calls.

## Diagnostic path

The [chat route](../backend/README.md#optional-diagnostics) accepts a question and up to two previous exchanges held in tab memory. General chat uses the accepted wording directly. Operational questions default to the monitored host. A short local refresh can repeat the previous screened question with fresh tool results and no previous answers. The system prompt separates device diagnosis from general explanations and requires observable evidence for app attribution. Local keywords select up to five relevant monitoring topics for system or mixed requests. The diagnostic agent runs the matching read-only tools before inference. The model cannot issue commands or request additional data. The backend forwards visible text from Gemini SSE or Ollama NDJSON through a bounded queue. The dashboard renders fragments while waiting for the final report. The chat client has no automatic deadline. Model response reads can wait indefinitely. Stop aborts the dashboard request. A disconnected JSON or streaming client cancels the provider task and releases the diagnosis slot. Connection setup, metadata and monitoring tools retain independent timeouts.

- `get_cpu_usage`, `get_cpu_temperature`, `get_memory_info` and `get_gpu_stats`
- `get_top_processes`, `get_disk_usage`, `get_network_stats` and `get_battery_info`
- `get_system_logs`, `get_running_services` and `get_performance_history`

Every function takes an empty object. The backend checks freshness on first read and reuses the summary for the rest of the diagnosis. Local screening blocks recognizable sensitive questions and drops suspicious context. Tool results use fixed labels, rounded measurements, aggregates and timestamps in JSON. For Ollama the backend can match the question against all visible process rows before limiting results. It pairs numeric PIDs with CPU and RSS readings and groups recognized executables. Only local summaries include this detail, selected unit states, hardware breakdowns and recent alerts. The sampler keeps the last 16 GPU readings in memory. GPU diagnostics compare the latest sample with a higher peak within 30 seconds. Only local Ollama gets fixed application labels for the top three visible engine contributions per sample. Journal diagnostics aggregate priorities 0–4 over the last hour into severity and category counts with coverage flags. Only local Ollama gets up to eight event summaries with timestamps, allowlisted units, fixed categories and validated error codes. Gemini gets aggregate data only. The session selects this projection before caching evidence or building a prompt. Keep raw log text and arbitrary command execution outside the model interface. Treat all system-sourced text as untrusted.

The verified settings route reads local Ollama metadata and persists the enabled flag, selected model and per-model Gemini reasoning levels outside the repository. Generation requires explicit activation and a user question. Gemini also requires an explicit matching model in the request. The dashboard excludes conversation history from other providers. Only the backend reads the Gemini API key and sends it in a header to the fixed Google API endpoint. Missing metrics do not prevent answering the general parts of a question. Each diagnosis reads one snapshot of those preferences and chooses the temperature from the locally classified intent. For Ollama, check local model metadata before sending summaries for a natural-language response. Enforce a ceiling of three HTTP requests and five tool invocations locally. Only Gemini generation retries HTTP 503 before streaming begins, with one and two seconds of backoff within the same request budget. No redirects, proxy settings or cloud fallback. The dashboard keeps incomplete text visible above tool events and excludes it from history. Show tool names and outcomes from execution events. Return a partial diagnosis when evidence or budget runs out.

## Development tooling

Introduce review agents for independent tasks with a defined output. A code reviewer identifies regressions with locations, a QA tester reports reproduction steps and outcomes, and an architecture reviewer evaluates dependencies and trade-offs. Capture proven procedures as skills for adding metrics, creating endpoints, implementing AI tools and verifying changes. These files are development aids and stay outside the application runtime.
