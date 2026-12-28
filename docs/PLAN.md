# Delivery plan

Work through one approved stage at a time. Use one branch per stage, starting from an up-to-date `main`. Keep implementation, tests, fixes and documentation together on that branch. Review the diff, scale testing to task complexity and record results and remaining limitations. A completed stage does not authorize implementation of the next one.

## Current progress

- **Stage 0 — merged into `main` in PR #1.** Established the Git workflow, development environment, product requirements, architecture and scoped Codex instructions.
- **Stage 1 — merged into `main` in PR #2.** Implemented and verified five independent reads for CPU, RAM, swap, filesystem capacity and per-interface traffic. The [backend guide](../backend/README.md) includes a runnable example. [Decisions D13–D17](DECISIONS.md) explain the measurement contract.
- **Stage 2 — merged into `main` in PR #3.** The [backend guide](../backend/README.md) documents the offline FastAPI server, response contract and local access limits.
- **Stage 3 — merged into `main` in PR #5.** The [frontend guide](../frontend/README.md) covers the React dashboard, manual refresh and recovery.
- **Stage 4 — [interactive demo published](https://github.com/DaniCh14/linux-insight/releases/tag/stage-4-demo).** Shared sampling, live charts and automatic reconnection are implemented. The user stopped the performance run early. See the verification record below.
- **Stage 5 — merged into `main` in [PR #7](https://github.com/DaniCh14/linux-insight/pull/7).** See [results and limitations](#stage-5-results).
- **Stage 6 — merged into `main` in [PR #9](https://github.com/DaniCh14/linux-insight/pull/9).** See [results and limitations](#stage-6-results).
- **Stage 7 — merged into `main` in PR #10.** See [results and limitations](#stage-7-results).
- **Stage 8 — implemented locally.** See [results and limitations](#stage-8-results).

## Next steps

Stage 9 covers desktop integration and requires separate approval.

## MVP 1 — Local system monitor

| Stage | Deliverable | Acceptance criteria |
| --- | --- | --- |
| 1 (merged) | CPU, RAM, swap, filesystem and network collectors | Pytest covers units, baselines, counter resets and inaccessible sources. Real measurements are cross-checked on Linux without root, a server or AI |
| 2 (merged) | FastAPI health and metric routes | Loopback API validates responses, exposes OpenAPI and passes integration tests for successful and partial reads |
| 3 (PR #5) | React dashboard | Real data, loading and offline states are visible. Type checks, production build and relevant Vitest tests pass |
| 4 (demo) | Shared sampler and live charts | Multiple clients reuse samples. Reconnect and bounded history work. Record a 30-minute run (stopped early at user request) against the [performance targets](PRD.md) |
| 5 (merged) | Dashboard redesign, process management, hardware details, live resource metrics and update settings | Meet the stage 5 checks below and the [process and hardware requirements](PRD.md). Preserve offline operation and shared sampling |

### Stage 5 acceptance checks

- **Dashboard.** Use an icon sidebar with accessible names, light and dark themes, customizable resource colors and reorderable panels. Show larger live charts with timestamps, units and values on hover and keyboard focus. Verify narrow layouts, contrast, keyboard navigation, stale data and reconnect gaps.
- **Processes.** Sort processes and rank the applications using the most CPU and RAM. Search individual processes by application, executable, task name, PID and available window titles. Handle disappearing processes. Verify confirmation, ownership and identity checks for End task and Force stop under R2.
- **Hardware.** Show component details, uptime, utilization and frequency per logical CPU, Intel GPU utilization and memory, temperatures, fan speeds, battery charge and battery health. Check dynamic discovery, missing sources and denied access under R3.
- **Storage and network.** Verify SSD read/write rates, received and transmitted traffic and reported link speed. Cover warm-up, zero activity, counter resets and disappearing interfaces.
- **Update settings.** Allow users to change the dashboard refresh interval. Verify multiple clients share the sampler, history stays bounded, slower measurements retain their timestamps and intentional display intervals do not create false gaps.

## MVP 2 — Diagnostics

| Stage | Deliverable | Acceptance criteria |
| --- | --- | --- |
| 6 | SQLite history and alerts | Aggregates survive restart. Retention expires old rows. Threshold duration and cooldown are tested |
| 7 | Services | Verify bounded inspection and manual Start, Stop and Restart under [R7](PRD.md) |
| 8 | Conversational diagnosis | Evaluations cover tool selection, missing evidence, injected instructions, budgets and privacy. Verify tool activity in the UI and continued monitoring during provider failure |

### Stage 7 acceptance checks

- **Services.** List and filter services on demand. Show state, startup configuration and description. Open the service panel for runtime measurements, unit file information and related events.
- **Related events.** Show warnings and errors inline for a selected service or an alert time window. Bound query time, bytes and result count. Distinguish limited permissions, unavailable sources, truncated results and empty results. Filter sensitive fields before display. Keep raw entries out of SQLite.
- **Controls.** Confirm the exact service and action, warn about disruption and allow cancellation. Enforce local user checks and critical service protection in the backend. Leave authorization to systemd and Polkit. Report denial, timeout, failure or success and refresh state. Keep controls unavailable to AI.
- **Verification.** Use synthetic service and journal fixtures and simulate all state changes. Cover rejected origins, unconfirmed requests, protected services, authorization failures and unavailable authentication agents. Verify monitoring continues during slow or failed queries.

## Desktop release

- **9 — Tauri integration.** Offer an optional `Ctrl+Shift+Esc` shortcut to open or focus Linux Insight. Report conflicts and preserve existing bindings unless the user approves a change. Package the frontend and backend, verify startup and shutdown, and test installation and launch on a clean compatible Linux environment.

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

### Stage 2 — 2026-12-20

- Verified the locked Python 3.12 environment, Ruff lint and formatting. All 37 Pytest cases passed, including 10 API cases covering OpenAPI references, first reads, zero and subsequent rates, partial access denial, timestamps, invalid responses and request restrictions.
- Started the loopback server without AI, exercised all six routes and OpenAPI on Linux, checked CPU and network rates after warm-up, confirmed host and origin rejection and observed clean shutdown.
- Sampling is request-driven. Concurrent clients influence the interval between readings. Browser integration, scheduled sampling and the 30-minute performance run remain for later stages.

### Stage 3 — 2026-12-21

- Verified Node.js 24 and npm 11. Reinstalled from the lockfile offline with lifecycle scripts disabled. ESLint, strict TypeScript and the production build passed. All five synthetic Vitest cases passed, covering loading, units, partial failures, rate warm-up, stale data, recovery and cancellation.
- Checked Firefox headless against the local API in development and production preview. Verified the four cards, network rows and timestamps, checked for horizontal overflow at 360 px and stopped the API to verify both stale and empty disconnected states.
- Refresh is manual after initial rate warm-up. Multiple clients still affect rate intervals. Continuous updates, charts and the 30-minute performance check remain in stage 4. Other browsers were not tested.

### Stage 4 — 2026-12-22

- Locked backend sync, Ruff lint and formatting passed. All 47 Pytest cases passed, including shared HTTP and WebSocket reads, bounded slow clients, source timeouts, origin checks and disconnect cleanup.
- ESLint, TypeScript, all six Vitest cases and the production build passed. Vite warned about the 672 kB minified JavaScript bundle (199 kB gzip). Firefox 162 headless showed four charts in production preview, reported disconnection and recovered automatically after an API restart. Other browsers were not checked.
- The user stopped the planned 30-minute run after about 18 minutes. The retained 10-minute checkpoint covered 600 dashboard updates with no CPU timestamp intervals over 1.5 seconds, a maximum interval of 1.002 seconds and no disconnects. Average backend CPU was 0.98% of one logical CPU and peak RSS was 48.77 MiB. Both were within target for that window. The full 30-minute targets remain unverified.
- Environment and method: Linux Mint 22.3, 20 logical CPUs, Python 3.12.3, one Uvicorn process, one Firefox dashboard and AI disabled. Core metrics ran every second and disk every 30 seconds. Divide the backend user plus system CPU time delta by elapsed monotonic time and multiply by 100. Read peak RSS from Linux VmHWM and observe changes to the first card's UTC timestamp. The run preceded a close-timeout safeguard and a chart code cleanup.

### Stage 5 results

- **Offline dashboard.** The [desktop launcher](../README.md#open-from-the-desktop) opens a dashboard with seven views. All viewers share one sampler. Each viewer can change chart colors, layout, theme and refresh interval. Closing the browser leaves the services running until explicit stop or logout.
- **Processes.** Search and sort processes or rank applications by CPU and RAM. End task and Force stop each require confirmation. The API checks ownership and process identity before sending a signal.
- **Firefox tabs.** Individual tabs in **Processes → Firefox Tabs** and the Overview summary require the [extension](../firefox-tabs/README.md) in the same profile. Automatic CPU and RAM estimates also require desktop accessibility and Firefox Process Manager open, unminimized and selected in its window. Minimizing pauses estimates. If they stay frozen after restoring, [relaunch Linux Insight](../firefox-tabs/README.md#desktop-launcher). Unloaded tabs lack readings and shared processes can yield ranges.
- **Hardware.** Verified CPU topology, uptime, memory, Intel graphics, temperatures, battery, SSD activity and network rates. [Fan speed and reserved graphics capacity were unavailable on the test laptop](../backend/README.md#hardware-and-processes).
- **Verification.** 78 backend, 15 frontend, 19 extension and 9 launcher helper tests passed, along with lint, type checks and the production build. Chromium covered narrow layouts and disconnection after navigation changes. Firefox integration was tested separately. Process termination was simulated.
- **Performance.** The 32-second API check exceeded the 2% single-CPU target. The 30-minute CPU, peak memory and sampling cadence check remains open.

### Stage 6 results

- **History.** One local SQLite writer stores ten-second CPU, RAM, swap and root disk averages. The [dashboard](../frontend/README.md#explore-the-dashboard) shows recording gaps, rolling one-hour, 24-hour and seven-day ranges and custom intervals in browser local time. The [backend settings](../backend/README.md#local-history-and-alerts) control retention and alert rules.
- **Alerts.** Duration and cooldown run independently of storage and AI. The collapsed summary in History & Alerts opens via Alert rules to show configured rules and up to 20 recent events in the current backend session. Rules require environment configuration and restart. Disk alerts use fresh 30-second readings.
- **Verification.** 87 backend and 23 frontend tests passed, including SQLite reopening, expiry, pagination, unavailable storage, duration and cooldown. Ruff, ESLint, TypeScript and the production build passed. Chromium confirmed matching start times across the four live charts and across the history charts, checked the 24 December 2026 local minimum for custom ranges, applied a custom local interval with a temporary backend, fit a 375 px viewport and marked results stale on disconnect. One synthetic cleanup of 60,480 expired rows took 16.7 ms. The 30-minute performance check remains open.
- **History interface follow-up.** Verified the collapsed summary, rule expansion, four charts, disconnect state and light theme at 375 px in Chromium. Reviewed the dark chart colors and gap shading with synthetic data. Frontend checks passed. Backend code was unchanged.

### Stage 7 results

- The [dashboard](../frontend/README.md#explore-the-dashboard) lists system services on demand and shows warnings and errors inside service and alert details. [Backend limits](../backend/README.md#services-and-logs) cover read budgets, local access and privacy. Search covers service names and descriptions. Event summaries omit raw messages.
- Start, Stop and Restart are restricted to Bluetooth and CUPS. The desktop may require Polkit authentication. Other services remain read-only. Actions and authorization failures were simulated. No live service change or interactive authentication was tested.
- All 99 backend and 26 frontend tests passed, including a slow journal read alongside metrics, protected services, cancellation and authorization errors. Ruff, ESLint, TypeScript and the production build passed. Chromium verified service inspection, filtered journal access, light theme, 375 px layout and disconnection using a temporary backend on an alternate loopback port. Other browsers and the outstanding 30-minute performance check were not exercised.
- **Services follow-up.** Removed the separate Logs tab. All 26 frontend tests, lint, type checks and production build passed. Chromium verified inline service events at 375 px, alert rule expansion and disconnection. Synthetic tests covered the ten-minute alert window. The unchanged backend suite was not rerun.
- **Service panel.** Added status badges, category icons and a responsive drawer with on-demand runtime and unit file details. All 101 backend and 27 frontend tests passed along with Ruff, ESLint, TypeScript and the production build. Chromium verified real service details, refresh, Escape, close, light mode at 375 px and disconnection. Icons are inferred from names. Missing fields are marked with a dash. No service control was exercised on real system units.
- **Sidebar follow-up.** Added grouped navigation, quick jump, compact mode, CPU and session alert badges and a desktop time card. The existing logo is unchanged. All 28 frontend tests, ESLint, TypeScript and the production build passed. Chromium verified keyboard navigation, collapse, light mode, disconnect and horizontal fit at 375, 820, 1024 and 1440 px. Backend code was unchanged and backend tests were not repeated.
- **Overview sidebar fix.** Scoped collapsed width to the sidebar so the compact Firefox Tabs summary cannot shrink it. Removed the uptime ring and trailing live status icon. With a simulated extension panel at 1440 px, Firefox and Chromium restored the sidebar from 82 to 307 px. Both passed narrow layout and simulated WebSocket disconnect checks. All 29 frontend tests, lint, type checks and production build passed. Backend code was unchanged and backend tests were not repeated.
- **CPU label.** Removed the sidebar percentage. Chromium verified the label online and offline. All 29 frontend tests, lint, type checks and build passed. Backend unchanged.

### Stage 8 results

- Collapsed desktop sidebar icons preview their labels on hover and keyboard focus. Chromium and Firefox verified both themes, scrolling, narrow layouts, live data and simulated disconnection. Frontend lint, TypeScript, 41 tests and production build passed. Backend checks were skipped for this UI-only change.
- Added [optional diagnosis](../backend/README.md#optional-diagnostics) and the [Diagnostics view](../frontend/README.md#explore-the-dashboard). Monitoring stays independent of Ollama. The backend filters questions locally, exposes eleven read-only tools and shows actual execution events even when the answer is incomplete.
- Ruff checks and formatting passed. Pytest passed 128 tests after the switch to local Ollama. Synthetic evaluations covered topic selection, unavailable and stale evidence, injected instructions, private identifiers, cached calls, budgets and provider errors. A concurrent API test received a new WebSocket sample during a delayed provider failure.
- ESLint, TypeScript, 30 Vitest tests and the production build passed. Vitest verified tool names, outcomes, evidence and recovery from request errors. Chromium verified live navigation, disabled AI, a 390 px viewport and disconnection using a temporary local API port because the default port was occupied.
- Replaced the hosted provider with local Ollama and removed its SDK. Offline tests reject cloud tags, remote metadata and redirects. Chromium verified a Romanian response from qwen2.5:7b using synthetic evidence. Generated language and reasoning can be inaccurate. No paid calls ran. Each question starts a new diagnosis. Keyword matching supports Romanian and English, can miss intent and limits the candidate tools to five.
- Added shared Ollama controls in Settings and Diagnostics. Model selection and activation persist across restarts. Refresh and connection tests use metadata only. The backend sets temperature to 0.0 for technical diagnostics, 0.65 for conversational explanations and 0.9 for brainstorming using local keyword matching. Technical keywords take priority. Unsupported topics still skip inference.
- After this update, Ruff, ESLint, TypeScript, the production build, 139 backend tests and 32 frontend tests passed. Chromium verified discovery of qwen2.5:3b and qwen2.5:7b, switching in both directions, saved selection across views, activation, connection checks, local answers with synthetic evidence, narrow layout and disconnection using isolated preferences. Temperature values were verified in simulated HTTP requests. The live backend reported both installed models.
- Restyled Diagnostics using the supplied visual reference. Chromium verified the local model controls at 1560 px and 390 px, including disconnection. The three targeted Diagnostics tests, lint, type checking and production build passed. No backend changes or model generation were needed.
- Diagnostics now retains drafts, pending requests and the latest result during sidebar navigation in the same tab. Chromium verified a delayed synthetic response arriving on CPU & RAM, the return to Diagnostics and disconnection. All 23 targeted Dashboard and Diagnostics tests, lint, type checking and the production build passed. Reloading still clears this in-memory state.
- Diagnostics now opens with an empty question field. Chromium verified the placeholder, disabled submit button and disconnected state. The three Diagnostics tests, lint, type checking and production build passed.
- Fixed the slow-computer fallback for Romanian and English questions about model latency. The reported first-question example produced an explanation about memory loading with zero monitoring tool calls in a local Ollama check. Romanian phrasing was uneven. Ruff and 64 targeted API and diagnostic tests passed. Keyword matching still limits coverage.
- General and mixed questions now retain accepted wording and use natural-language replies. The dashboard keeps at most two prior exchanges in tab memory. New chat clears them. The backend screens text for common sensitive patterns and attaches relevant summaries as JSON. Screening and tool selection are heuristic.
- Ruff, 147 backend tests, ESLint, TypeScript, the production build and 24 targeted frontend tests passed. Chromium verified general replies without monitoring events, context reset, navigation and disconnection using simulated responses. Local 3B and 7B trials used synthetic data. The 7B trial addressed both parts of a mixed RAM question. Both models produced inaccuracies in general Romanian answers.
- Added optional Gemini 3.1 Flash-Lite alongside local Ollama. The dashboard identifies cloud requests and excludes context from other providers. Ruff, 148 backend tests, ESLint, TypeScript, 35 frontend tests and the production build passed. Chromium verified the live model list and simulated Gemini selection at 1500 px and 390 px, including disconnection. Google model metadata was verified. Generation, redaction and redirect rejection used synthetic responses only. Actual answer quality and generation quota remain unverified.
- Added Gemini Helium alongside Flash-Lite. Both models passed Google metadata checks. Chromium verified both options in Settings and Diagnostics with the running API, simulated Helium selection and disabled submission on disconnect. Ruff, 149 backend tests, ESLint, TypeScript, 36 frontend tests and the production build passed. Generation tests used synthetic responses, so live quota and answer quality remain unverified.
- Streamed Diagnostics replies from Gemini and Ollama with a final report for evidence and history. Ruff, 152 backend tests, ESLint, TypeScript, 37 frontend tests and the production build passed. Chromium verified early text, completion, reload during generation, another submission and disabled controls after WebSocket disconnection using a delayed synthetic Gemini stream and live dashboard connection. Provider tests used synthetic data. Live model latency and quality were not measured.
- Added per-model Gemini reasoning in Settings and Diagnostics with Minimal as the initial value. Requested uncompressed SSE and disabled content sniffing for streamed reports. Firefox and Chromium displayed ten synthetic updates individually. Chromium verified level persistence across model and view changes and layout at 390 px with isolated preferences. Ruff, 152 backend tests, ESLint, TypeScript, 38 frontend tests and the production build passed. The reported delay with live Helium remains unmeasured.
- Restyled the Diagnostics answer card and added lazy-loaded Markdown rendering for streaming and completed replies. Chromium verified a synthetic answer against the live dashboard in light and dark themes, at 390 px and after disconnection. ESLint, TypeScript, 39 frontend tests and the production build passed. Visual structure depends on the Markdown supplied by the model.
- Refined Diagnostics typography with the locally available Ubuntu Sans font and a 1,130 px maximum card width. Chromium verified the reference text in both themes and at 390 px, including disconnection. Font availability and viewport width affect line breaks. The 39 frontend tests, lint, type checking and build passed.
- Restyled the Diagnostics form with a header switch, grouped model and connection controls and four Romanian draft suggestions. Chromium verified both themes, widths from 320 to 1600 px, keyboard focus after selecting a suggestion and disabled submission on disconnect. The local classifier selected the expected topics for all four drafts. All 40 frontend tests, ESLint, TypeScript and the production build passed. No live generation ran for this UI change.
- Centered the Diagnostics heading, form and answer horizontally in the content area. Chromium measured equal margins at seven widths from 320 to 1920 px using simulated AI settings and a synthetic reply, and verified disconnected submission. ESLint, TypeScript, all 40 frontend tests and the build passed.
- Reproduced Gemini usage-only events and output exhaustion with synthetic streams. Kept truncated output visible and excluded it from history. Added distinct rate limit, timeout and provider availability messages. Verified metadata with Google and simulated replies in Chromium, including WebSocket disconnection. Ruff, 158 backend tests, ESLint, TypeScript, 41 frontend tests and the build passed. The original symptom remains unconfirmed and live generation was not exercised.
- Removed the 500-token Ollama override. Incomplete replies stay above available evidence and out of history. Gemini retries HTTP 503 twice before streaming within the three-request budget. Ruff, 159 backend tests, ESLint, TypeScript, 44 frontend tests and the build passed. Chromium verified a synthetic truncated Ollama reply with live monitoring and a simulated disconnect. No live generation ran. The original interruption remains unconfirmed. This version retained the 90-second and 8,000-character limits.
- Journal diagnostics now include priorities 0–4. Ollama receives up to eight filtered event summaries with known services and validated codes. Gemini receives aggregates only. Ruff and 164 backend tests passed with synthetic provider requests, injected journal text, coverage limits, denied access and empty results. No personal journal or live model was queried. Unknown services and unfamiliar message formats can reduce detail. Frontend code was unchanged for this update.
- Removed generation deadlines and model response read timeouts for Ollama and Gemini. Stop cancels a pending question and preserves incomplete text outside history. The 8,000-character bound and independent tool and connection limits remain. Ruff, 167 backend tests, ESLint, TypeScript, 45 frontend tests and the build passed. Tests advanced the backend clock by three minutes and verified cancellation for both response formats. Chromium verified Stop, resubmission and monitoring disconnection using simulated replies. No live model generation ran.
- Reworked Diagnostics around the supplied two-column reference with a local SVG, provider-aware settings, an editable multiline question and four quick checks. The terminal button opens dashboard navigation. Chromium and Firefox verified both themes, widths from 320 to 1586 px, Ctrl+K, draft focus, model switching, evidence and disconnection using simulated chat and provider settings. Chromium also verified live Ollama availability without submitting a question. ESLint, TypeScript, 46 frontend tests and the build passed. Backend checks were skipped for this UI change. Installed fonts can affect line wrapping.
- Restored the shared dashboard sidebar on Diagnostics and removed the persistent save confirmation. Layout now adapts to the available content width. Chromium and Firefox verified navigation, collapse and expansion, both themes, simulated disconnection and widths from 320 to 1586 px. Chromium confirmed live Ollama availability. ESLint, TypeScript, 46 frontend tests and the build passed. Backend checks were skipped for this UI-only change.
- Diagnostics now shares the sidebar palette in both themes, including teal controls, result accents and a recolored local computer illustration. Chromium and Firefox verified navigation, both themes, widths from 320 to 1586 px and simulated disconnection. Chromium also checked live Ollama availability. AI replies were simulated. ESLint, TypeScript, 46 frontend tests and the build passed. Backend checks were skipped for this visual change.
- Updated Diagnostics to match the single-column reference with inline model selection, a Settings popover and responsive quick checks. Chromium verified live Ollama status, draft focus, the settings menu, theme switching and disabled submission after simulated WebSocket loss. Checked widths of 320, 390, 1024 and 1806 px. ESLint, TypeScript, all 46 frontend tests and the production build passed. No backend tests or live generation ran for this UI change.
- Replaced CPU & RAM and GPU & Graphics with responsive live panels, local SVG illustrations, selectable windows and display pause. Added optional hybrid core topology, maximum clocks and visible DRM engine percentages. Ruff, 167 backend tests, ESLint, TypeScript, 47 frontend tests and the production build passed. Chromium checked both themes, pause, range changes, simulated disconnection and widths of 320, 390, 1180 and 1540 px. Browser checks used synthetic data and a running legacy API. Direct local collector checks confirmed hybrid and engine support. The new fields require an API restart and depend on kernel visibility.
