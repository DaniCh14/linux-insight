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
| `/api/v1/metrics` | Shared snapshot including all [hardware and process sources](#hardware-and-processes) and the four individual responses |
| `/api/v1/metrics/cpu` | Aggregate CPU sample with cumulative busy and idle seconds and usage percent |
| `/api/v1/metrics/memory` | Independent `ram` and `swap` samples in bytes |
| `/api/v1/metrics/disk` | Root filesystem sample in bytes |
| `/api/v1/metrics/network` | Interface map under `value.interfaces` with byte counters and rates in bytes per second |
| `/api/v1/history/range/{start}/{end}` | Up to 360 averages for a time interval in Unix milliseconds |
| `/api/v1/history/0` | Latest 60 aggregates in chronological order, recording status, active rules and recent alerts |
| `/openapi.json` | Machine-readable schema available offline |

Each source retains its UTC timestamp. Source failures return HTTP 200 with a null value and a source error. Other samples remain usable. The server takes an initial sample at startup, then updates CPU, RAM, swap and network every second. Disk updates every 30 seconds and retains its own timestamp between reads. Every metrics GET route reads the latest validated snapshot. Requests never advance the rate baselines. Restarting clears them.

### Live stream

Connect to `ws://127.0.0.1:8000/api/v1/metrics/live` for the latest snapshot immediately and subsequent updates as JSON text in the aggregate HTTP format. The server requires exactly one allowed Origin (the matching HTTP host or `http://127.0.0.1` on port 5173 or 4173), an allowed Host and no query. Up to 16 clients may subscribe. Sending application data closes the connection. A slow sender skips intermediate snapshots and has a five-second send timeout.

A failed, invalid or timed-out collector produces a source error. Each scheduled collector has a 500 ms wait budget and at most one outstanding worker. Python cannot interrupt a blocked system call. Until it finishes, that source stays unavailable and other sources continue updating.

### HTTP access

The launcher binds to `127.0.0.1:8000` with fixed defaults. GET requests must use that host or `localhost:8000` and any Origin must match the HTTP host exactly. History GETs also accept the two dashboard origins listed above. Invalid hosts or origins return 403. Query parameters return 400. Unexpected HTTP handler errors return 500 with `internal_error`. Local processes can read the API without credentials.

## Local history and alerts

One backend process writes ten-second mean usage percentages to `$XDG_DATA_HOME/linux-insight/history.sqlite3`, defaulting to `~/.local/share/linux-insight/history.sqlite3`. Only the UTC window end in Unix milliseconds, a gap flag and CPU, RAM, swap and root disk percentages are saved. Unavailable readings are omitted from means and empty series are null. Disk usage holds its most recent 30-second reading. Incomplete windows are discarded on shutdown or a collection break. Retention runs at startup and on each write. The default is seven days.

GET `/api/v1/history/range/{start}/{end}` groups records from start inclusive to end exclusive over at most 31 days. The first available observation stands alone so all ranges containing it start at the same time. Up to 359 further groups cover the remaining time, with a minimum width of ten seconds. Each group reports the mean of available values per metric, the last window end and any recording gap. Retention still applies.

GET `/api/v1/history/0` returns the latest page. Replace 0 with the response's non-null `older` cursor or a UTC timestamp in milliseconds for records strictly before that instant. Up to four readers run concurrently. A busy or failed store can report `available=false`. Live monitoring and alert evaluation continue independently.

Rules trigger on continuous usage strictly above the threshold. CPU defaults to 90% for 30 seconds, RAM to 85% for 60 seconds and root disk to 95% for 60 seconds. Each rule can repeat after 300 seconds. A missing or normal reading resets the duration but preserves the cooldown. Disk alerts evaluate only on fresh filesystem reads. The last 20 events and timers live in memory until backend restart.

Export settings before starting the API. This example replaces all rules with one swap rule. The backend does not load .env files.

```bash
export LINUX_INSIGHT_RETENTION_DAYS=14
export LINUX_INSIGHT_ALERT_RULES='{"swap":{"threshold":80,"duration":30,"cooldown":120}}'
uv run --offline --locked python -m app.api.main
```

Retention accepts 1–365 days. The JSON object accepts cpu, ram, swap and disk keys. Use 0–100 percent, 0–86400 seconds for duration and 1–86400 seconds for cooldown. An empty object disables alerts. Invalid settings fall back to their respective defaults and the dashboard displays a warning. Run `uv run --offline --locked pytest -q tests/test_history.py tests/test_api.py` for storage and API checks.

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

## Hardware and processes

The aggregate GET and WebSocket return these additional timestamped readings. Missing optional fields are null. No command lines, environment variables, serial numbers or device UUIDs are included. Local applications with loopback access can read process names, application labels, executable basenames and PIDs.

| Source | Interval | Interpretation |
| --- | --- | --- |
| processor | 1 s | Estimated time since boot, UTC boot timestamp, uptime source and logical CPU deltas from procfs. `physical_cores` counts distinct sysfs `topology/core_cpus_list` groups for online CPUs and is null if topology is incomplete. It refreshes every 30 seconds or when the online CPU set changes. CPUFreq policy lists identify shared clocks. The scaling frequency is reported in MHz |
| drives | 1 s | Non-rotational whole devices with a device link in sysfs. The read_bps and write_bps fields use bytes per second from monotonic counter deltas. Removable flash can also qualify. Optional capacity_bytes uses the whole block device size in 512-byte sectors |
| network | 1 s | Driver and PCI model where available. Link speed in bits/s uses psutil or the Wireless Extensions transmit rate. Traffic can include local transfers. The wireless flag reflects sysfs wireless or phy80211 entries. The connected field reports carrier state or null when unreadable |
| gpu | 2 s | DRM sysfs and visible Intel i915 or xe clients. Client descriptors are rediscovered every 30 s. The fallback estimates the busiest engine class from engine-time deltas, capped at 100% |
| processes | 3 s | Linux process name, PID, start ticks, RSS in bytes and CPU time delta divided by elapsed time. One fully occupied logical CPU is 100%. Multithreaded processes may exceed 100% |
| sensors | 3 s | Dynamic hwmon temperature and fan inputs. Zero RPM is a valid reading |
| batteries | 10 s | Charge from capacity. Health is 100 times full divided by design capacity for one battery using either energy or charge in matching units |
| modules | 30 s | EDAC memory type and module capacity where exposed |

The processor exposes optional sibling lists from core_cpus_list, P/E classes from the cpu_core and cpu_atom PMU CPU lists and maximum frequencies in MHz from cpuinfo_max_freq. The GPU engine_percent map sums visible client counter deltas per engine class, capped at 100% of one engine. Missing baselines and reset counters contribute no estimate. An empty map means no class could be measured.

GPU memory distinguishes dedicated VRAM, shared allocations, resident shared pages and reserved graphics RAM. DRM client totals can miss inaccessible clients and double-count shared buffers. Redacted graphics reservation addresses yield an unknown capacity. Intel integrated graphics are identified by vendor and the conventional integrated PCI function in the absence of reported dedicated capacity.

An optional startup worker runs `/usr/bin/vulkaninfo --text` once with a six-second timeout and keeps only the byte size of a single unambiguous Intel integrated Vulkan heap. The heap is a driver-reported size for Vulkan applications. Actual available memory varies. If the tool is missing, monitoring continues with this field unavailable.

### Uptime and boot time

The processor reports `uptime_seconds` including suspend time, `booted_at` in UTC and `uptime_source`. With `timesync`, the collector subtracts the monotonic offset of the first early systemd-timesyncd synchronization from its wall timestamp. This can correct excess suspend time after a clock adjustment. The optional 150 ms journal probe requests only the first matching synchronization or sleep event ID and metadata for this boot. It caches the reference and can retry during the first ten minutes. It never requests message text or changes the system clock.

A missing, late or post-suspend sync, denied access, or a duration outside the monotonic-to-kernel range (one second tolerance) falls back to `kernel` via `/proc/uptime`. An unreadable uptime yields null fields. Estimates depend on available journal history and current wall-clock accuracy.

### Application and window search

The sampler associates individual processes with desktop entry names using the task name and the executable basename when accessible. Desktop labels refresh every minute. Shared executables can make labels ambiguous. The original task name, PID and start ticks remain authoritative for process actions. No process arguments are collected.

During a search the dashboard can also POST up to 128 characters of plain text to `/api/v1/processes/windows`. The same origin and socket ownership checks as process control apply. Up to four lookups can run concurrently. Optional X11 lookup uses `/usr/bin/wmctrl -lpx` with a 350 ms timeout. When a search includes a letter and at least two characters, `/usr/bin/busctl` also checks the HTTP(S) hostname reported by MPRIS players on the user bus within a shared 450 ms budget. This can identify a background media session after the window title changes.

Results contain only the matching process IDs, start ticks and source (window or media). The query stays on loopback. The server discards window titles and player metadata. A missing window source without a media match, an unverified caller or a busy lookup returns null. Neither source lists all browser tabs.

### Firefox tab estimates

The [optional Firefox extension](../firefox-tabs/README.md#automatic-estimates-for-one-firefox-session) reads the visible Firefox Process Manager tab. It can share a window with the extension setup tab. Support was checked with Firefox 162 in English on Linux X11. The system interpreter at `/usr/bin/python3` needs PyGObject and Atspi 2.0. The regular API command leaves this integration off. To opt in for a running browser with accessibility already available, run these commands from `backend/` in place of the usual API command. Enter the main browser PID shown by Firefox.

```bash
read -r -p "Firefox main PID " browser_pid
LINUX_INSIGHT_FIREFOX_PID="$browser_pid" uv run --offline --locked python -m app.api.main
```

The bridge never changes desktop accessibility settings. Accessibility can expose interface contents to other local applications. Use it only in a trusted session. Hiding or closing the manager tab stops readings. Exiting that browser process ends the association even if the PID is reused.

POST `/api/v1/processes/firefox` accepts a 32-character lowercase hexadecimal nonce as plain text with the same origin and socket checks as window search. Up to four requests can enter verification and lookup together. Each verified request waits up to 850 ms for its turn. One helper runs at a time with a two-second timeout and a separate nonce for each request. The helper checks the browser process and document URL, reads individual tab rows and returns a Unix observation timestamp and lists of individual estimates keyed by SHA-256 of nonce plus title. Titles and addresses are never logged or returned. A viewer knowing the nonce can test title guesses. CPU is a percentage of the whole computer with a separate flag for values below 0.01%. Memory in bytes is converted from Firefox's rounded binary units. Unsupported formats and missing cells are unavailable. A missing source returns null.

### Manual process control

Run the browser, Vite and backend under the same ordinary Linux account. Confirm each action in the dashboard. The backend can run without a terminal. POST `/api/v1/processes/stop` accepts up to 1024 bytes of plain-text JSON from the exact Vite development or preview origin. The API checks the client connection and dashboard listener against Linux socket owners in `/proc/net/tcp` and `/proc/net/tcp6`. If it cannot verify ownership, it refuses the action. Monitoring remains available.

This trusts the local account. Software running as that user can also send signals directly. The dashboard disallows framing. Before sending a signal through a Linux pidfd, the backend validates the latest selection, live process name, start ticks and user IDs. PID 1 and the API process are protected.

End task sends SIGTERM and waits up to 250 ms. Only a pending request enables a separately confirmed SIGKILL for that instance for 60 seconds. No automatic retries or privileged fallback are available. Exercise the synthetic controls with `uv run --offline --locked pytest -q tests/test_details.py`.

## Services and logs

Use systemd with systemctl and journalctl under /usr/bin. Run the backend and browser as the same ordinary desktop user. The three POST routes use the [manual process control](#manual-process-control) origin, socket ownership and 1024-byte plain-text JSON checks. Private filters stay out of URLs. The server disables response caching. No service data enters the sampler or history database.

| Route | Request | Behavior |
| --- | --- | --- |
| `/api/v1/services` | `{}` | Merge loaded system services and installed unit files. Return up to 2,000 rows. Unloaded units have no active state in this snapshot |
| `/api/v1/services` | `{"name":"cups.service"}` | Read a single service snapshot with systemctl show. Return the main PID, unit memory in bytes, active duration in seconds, fragment path, preset, type, state and startup configuration in detail |
| `/api/v1/logs` | `{"start":1000,"end":2000}` | Unix milliseconds, up to 24 hours. Optional exact service name and priority (0–7). Return at most 200 newest accessible events |
| `/api/v1/services/control` | Confirmed name, action and boolean confirmed flag | Start, stop or restart bluetooth.service or cups.service after verifying the canonical loaded unit. All other units are protected |

MemoryCurrent covers the unit cgroup. Active duration uses the monotonic clock and excludes suspend time. Missing values and an unset main PID are null. A real zero-byte reading remains zero.

Three reads and one action can run concurrently. Each read command has three seconds and a combined 1 MiB output budget. A warning on a successful command sets `limited`. A row cap sets `truncated`. The journal response contains time, service, priority and a fixed English category inferred from the message. Categories can be imprecise, particularly for localized text. Raw messages, unselected fields and command errors stay out of responses. Service names and descriptions remain visible locally.

The application runs without sudo. systemd applies the host Polkit policy and can request authentication through the desktop agent. The browser never handles credentials. If authorization is unavailable, check the desktop session and agent. A 60-second command timeout can leave a submitted job running. Reload state before deciding whether to retry. Stopping a socket-activated service may be temporary. Startup configuration stays unchanged.

Run `uv run --offline --locked pytest -q tests/test_systemd.py tests/test_api.py` from this directory. The tests simulate service operations and permission failures.

## Optional diagnostics

Monitoring works offline without either provider. AI is off by default. Choose a provider in **Diagnostics** or **Settings → AI Settings**. No automatic fallback occurs.

**Google Gemini** supports Gemini Helium and [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite). Create a private `backend/.env` file with permissions 600 and one line containing `GEMINI_API_KEY=` followed by the key. An exported backend variable of the same name takes precedence. The backend reads only this setting from the file. Keep credentials out of the frontend. Select Gemini and enable AI. **Test connection** requests model metadata from Google. Only **Ask Gemini** sends the filtered question, eligible Gemini context and relevant system summaries to Google over HTTPS. Internet access is required and API charges may apply. The chat request must specify the selected Gemini model. Local model discovery may fail without preventing Gemini use.

**Local Ollama** works offline after setup. Install [Ollama](https://ollama.com/download/linux) and check `ollama list`. If needed, download the default model once with `ollama pull qwen2.5:7b`. Subsequent diagnoses need no internet or API key. Keep Ollama running locally.

Select **Settings → AI Settings → Enable AI** to opt in and choose an installed model. The environment supplies initial defaults. For a manual launch with AI enabled, run these commands from `backend/` after stopping any existing API instance.

```bash
export LINUX_INSIGHT_AI_ENABLED=true
export OLLAMA_BASE_URL=http://127.0.0.1:11434
export OLLAMA_MODEL=qwen2.5:7b
uv run --offline --locked python -m app.api.main
```

For the desktop launcher, put the following in `~/.config/systemd/user/linux-insight-backend.service.d/ollama.conf` and run `systemctl --user daemon-reload`. Restart the running API with `systemctl --user restart linux-insight-backend` or open the launcher if stopped. After a dashboard change, the saved preferences take precedence over the enable flag and model defaults. Use **Enable AI** to switch off without restarting.

```ini
[Service]
Environment=LINUX_INSIGHT_AI_ENABLED=true
Environment=OLLAMA_BASE_URL=http://127.0.0.1:11434
Environment=OLLAMA_MODEL=qwen2.5:7b
```

Open **Diagnostics** in the [dashboard](../frontend/README.md) and choose **Ask Ollama**. Only HTTP on 127.0.0.1 with an explicit port is accepted. Use a local model tag in name:version or namespace/name:version form. The backend checks /api/show for a local GGUF model before sending a chat request to /api/chat. It rejects cloud tags and remote model metadata. No automatic downloads, proxies, redirects or retries. Ollama controls its own generation length. The backend omits `num_predict` and accepts up to 8,000 characters per answer. The local Ollama installation is trusted.

`POST /api/v1/ai/settings` accepts a text/plain JSON body from the verified dashboard. The supported actions are `read`, `refresh`, `test`, `enable` (with a boolean `enabled`) and `select` (with a string `model` and an optional Gemini `level`). The selector includes Gemini alongside up to 256 local tags discovered via `/api/tags` when enabled. Refresh and test are explicit metadata requests even when AI is off. For Ollama, test and selection also check the installed model via `/api/show`. No generation occurs during these operations. The backend atomically saves the switch, model and per-model reasoning preferences to `$XDG_CONFIG_HOME/linux-insight/ollama.json` (default `~/.config/linux-insight/ollama.json`). The chat request can include the expected model name to detect a stale selection.

Gemini requests use the saved reasoning level in `generationConfig.thinkingConfig.thinkingLevel`. Both models start at `MINIMAL` and support `LOW`, `MEDIUM` and `HIGH`. Helium also supports `XHIGH`. Each question uses the level saved at submission. Higher reasoning can increase the delay before visible output. The 2,048-token output budget includes reasoning.

For GPU questions, both providers receive the busiest device's current utilization, known engine percentages and any higher observed peak in the last 30 seconds. The sampler retains up to 16 GPU samples in memory. A current sample older than eight seconds is unavailable. The peak and latest reading can come from different devices or apps.

Only Ollama receives up to three visible app and engine contributions for each reported reading. The Intel DRM collector groups engine counter deltas by a fixed list of executable labels. Multiple descriptors for a client count once. Unrecognized clients and clients shared across different labels are grouped as unidentified. Newly opened descriptors may take 30 seconds to discover and need a baseline. The labels are hints and cannot identify tabs or specific tasks. The percentages describe engine time, can overlap and should not be added. GPU evidence excludes raw client names, PIDs and paths. The extra attribution fields are excluded from HTTP and WebSocket metrics.

For local process questions, the backend searches all visible rows in a snapshot up to ten seconds old. Ask about a recognized application, a PID of up to six digits or an exact executable after “procesul”. Only fixed labels and numeric PIDs identify results. Unknown executables appear as Unidentified. A targeted lookup reports match counts, totals and up to five rows by RSS. General rankings combine the five busiest processes and five largest by RSS, with separate totals for leading multi-process groups. List requests include up to 40 recognized labels. CPU uses 100% per logical CPU. Shared pages can count repeatedly in RSS. Processes sharing a runtime may belong to unrelated jobs. Current readings cannot identify the cause of earlier spikes. Gemini process evidence remains anonymous and aggregate.

Depending on the question and available sensors, Ollama can also receive core activity and frequencies, uptime, temperature ranges, fan RPM, memory module sizes, battery health, GPU memory, disk space, SSD rates and network throughput by interface class. Missing fan data is unavailable. Local history adds means and up to five alerts within ten minutes. Local service summaries include up to 20 known units, prioritizing requested units and failures. No raw process names, command lines or service descriptions are copied into evidence.

For journal questions, Diagnostics reads the newest 200 accessible events from the past hour at priorities 0–4, from emergency through warning. Both providers receive severity and category counts, the check time and a partial coverage flag. Ollama also receives up to eight events ordered by severity and then recency. Each includes UTC time, severity, a recognized service name or `Unidentified`, and a fixed message category. Recognized Linux errno values and systemd exit statuses are included when available. Gemini receives no individual events. Raw messages stay out of both prompts and tool evidence. Classification can miss localized or unfamiliar wording. The exact priority filter in Services is unchanged.

The backend sets `options.temperature` per question. Monitoring, explicit JSON, logs and Linux command topics use 0.0 and take precedence over other wording. Explicit chat or explanation keywords use 0.65. Creative or brainstorming keywords use 0.9. General questions default to 0.65. Replies are plain text inside the API response. The tools remain read-only.

Run `uv run --offline --locked pytest -q tests/test_diagnosis.py tests/test_api.py` for offline evaluations with simulated responses.

`POST /api/v1/chat` requires the dashboard origin and same-user socket checks. Send a text/plain JSON object such as `{"question":"Why is RAM usage high?"}`. The limit is 400 characters per question and 16 KiB for the full body. Optional `history` contains up to two question and answer pairs with at most 1,200 characters per prior answer. One diagnosis runs at a time. Ollama and Gemini generation have no application deadline or response read timeout. Client disconnects cancel pending work for both JSON and streaming requests. Connection, upload, metadata and tool timeouts still apply. Providers may impose their own limits. A tool read has four seconds. The backend limits each question to three HTTP requests and five tool invocations. Partial results retain execution events even on model failure.

The dashboard sends `Accept: application/x-ndjson` on the chat POST. Each UTF-8 line contains a JSON object. Zero or more `{"delta":"text"}` fragments precede a final report with the validated answer, status and tool events. Gemini usage-only events are skipped. Gemini generation retries HTTP 503 twice, after one and two seconds, within the three-request budget. An interrupted stream is never replayed. Ollama’s `done_reason: length` and Gemini’s `MAX_TOKENS` preserve streamed text but leave the final answer null. The final status distinguishes output exhaustion (`output_limit`), HTTP 429 (`rate_limited`), HTTP 503 (`provider_busy`) and timeouts (`timed_out`). A missing final report means the stream was interrupted. Other clients receive the original single JSON report.

System questions default to the monitored machine. With Ollama, ask “Ce aplicații consumă cel mai mult din GPU?” without specifying the computer. For general examples, say “în general”. CPU and memory rankings cannot establish application use of the GPU, disk or network. GPU questions use visible engine contributions. Network and disk tools provide system or device readings only. The prompt asks for measured findings first and explicit limitations when evidence is missing. A model may still make mistakes.

A short local refresh such as “Și acum?” repeats the last screened diagnostic question against fresh readings, excluding past answers. It can look back through up to two turns, skipping another refresh. Other accepted questions retain their wording. Local keyword matching selects up to five [tools](../docs/ARCHITECTURE.md#diagnostic-path) for relevant device questions. Selection can miss intent. General chat needs no measurements. Missing data is labeled so the model can still address other parts of a question. Measurements are summarized as JSON with timestamps, rounded values, provider-specific rankings and counts. Check generated advice against the evidence. Neither web browsing nor command execution is available to the model.

The backend rejects questions with recognizable sensitive content such as credential assignments, email addresses, paths, command lines or logs. It omits matching prior exchanges. This heuristic can miss sensitive text and block harmless input. Avoid private information. The selected model receives accepted messages, including eligible prior turns. Linux Insight writes no conversations to disk.
