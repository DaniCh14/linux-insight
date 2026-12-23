# Delivery plan

Work through one approved stage at a time. Use one branch per stage, starting from an up-to-date `main`. Keep implementation, tests, fixes and documentation together on that branch. Review the diff, scale testing to task complexity and record results and remaining limitations. A completed stage does not authorize implementation of the next one.

## Current progress

- **Stage 0 — merged into `main` in PR #1.** Established the Git workflow, development environment, product requirements, architecture and scoped Codex instructions.
- **Stage 1 — merged into `main` in PR #2.** Implemented and verified five independent reads for CPU, RAM, swap, filesystem capacity and per-interface traffic. The [backend guide](../backend/README.md) includes a runnable example. [Decisions D13–D17](DECISIONS.md) explain the measurement contract.
- **Stage 2 — merged into `main` in PR #3.** The [backend guide](../backend/README.md) documents the offline FastAPI server, response contract and local access limits.
- **Stage 3 — merged into `main` in PR #5.** The [frontend guide](../frontend/README.md) covers the React dashboard, manual refresh and recovery.
- **Stage 4 — [interactive demo published](https://github.com/DaniCh14/linux-insight/releases/tag/stage-4-demo).** Shared sampling, live charts and automatic reconnection are implemented. The user stopped the performance run early. See the verification record below.
- **Stage 5 — implemented locally.** The dashboard, manual process controls, hardware details, device rates and viewer settings are on `stage-5-dashboard`. See verification below.

## Next steps

The user approved the expanded stage 5 scope on 2026-12-22. Review the local changes and outstanding performance target before publication. Later stages require separate approval.

## MVP 1 — Local system monitor

| Stage | Deliverable | Acceptance criteria |
| --- | --- | --- |
| 1 (merged) | CPU, RAM, swap, filesystem and network collectors | Pytest covers units, baselines, counter resets and inaccessible sources. Real measurements are cross-checked on Linux without root, a server or AI |
| 2 (merged) | FastAPI health and metric routes | Loopback API validates responses, exposes OpenAPI and passes integration tests for successful and partial reads |
| 3 (PR #5) | React dashboard | Real data, loading and offline states are visible. Type checks, production build and relevant Vitest tests pass |
| 4 (demo) | Shared sampler and live charts | Multiple clients reuse samples. Reconnect and bounded history work. Record a 30-minute run (stopped early at user request) against the [performance targets](PRD.md) |
| 5 (implemented locally) | Dashboard redesign, process management, hardware details, live resource metrics and update settings | Meet the stage 5 checks below and the [process and hardware requirements](PRD.md). Preserve offline operation and shared sampling |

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
| 7 | Service and journal inspection | Unprivileged queries respect time and size limits. Permission failures and privacy filtering are covered |
| 8 | Conversational diagnosis | Evaluations cover tool selection, missing evidence, injected instructions, budgets and privacy. Verify tool activity in the UI and continued monitoring during provider failure |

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

### Stage 5 — 2026-12-22

- Verified the locked Python 3.12 environment, Ruff, formatting and 55 synthetic Pytest cases. Tests cover instance changes, termination, denied requests, partial hardware data, counter resets and slower timestamps shared across viewers. Signals were simulated throughout. No real process was targeted through the dashboard.
- Node 24, ESLint, TypeScript, nine synthetic Vitest cases and the production build passed. Chromium headless opened all four views at 320, 360 and 1280 px with no page overflow. Checked keyboard and pointer chart inspection, panel movement, color and interval changes, theme switching and recovery with a chart gap after restarting the API. Automated contrast checks found no violations on the dark overview and all light pages. Firefox and screen readers were not checked in this stage.
- Cross-checked the live processor count, uptime and memory against procfs. Confirmed integrated Intel DRM counters, the optional Vulkan heap, EDAC, battery, sensor, SSD and wireless speed availability. Dedicated VRAM is separate from integrated allocations. The kernel hides the reserved graphics capacity from the current user. See [source limitations](../backend/README.md#hardware-and-processes).
- Short CPU checks used one local Chromium preview and the API process user and system tick delta divided by elapsed time and ticks per second. After reducing repeated reads and worker contention, the final 32-second observation remained above the 2% single-CPU target. Process scans and DRM descriptor discovery add work. The full 30-minute CPU, peak RSS and cadence targets remain unverified.
- Follow-up for R2 removed the terminal prompt. The API now verifies socket ownership automatically. Ruff, formatting, 56 backend tests, ESLint, TypeScript, nine frontend tests and the production build passed. Chromium preview verified the offline view, live cancellation without a code and automatic authorization using an absent synthetic PID. End and force signals remained simulated. The new flow was not checked in Firefox.
- Application search follow-up passed 58 backend tests, 10 frontend tests, Ruff, formatting, ESLint, TypeScript and the production build. Chromium preview verified application and child matches, an X11 title match without a stop action, empty results, narrow layout and cancellation. No real signals were sent through the dashboard. Background tabs without a separate window title remain outside X11 lookup. Native Wayland and browser extensions were not tested.
- Background media search follow-up added an optional local MPRIS hostname lookup and a Processes link with a preset search. A synthetic test covered a missing window source, and Firefox and Chromium previews showed a live media match, hid the host stop button and passed narrow and disconnected checks. Ruff, formatting, 59 backend tests, ESLint, TypeScript, 11 frontend tests and the build passed. A tab without a visible title or a reported media session still needs browser integration.
- Firefox follow-up separates website matches from Linux process rows. The [optional extension](../firefox-tabs/README.md) lists individual tabs and confirms Close tab independently of End task. In an isolated Firefox 162 profile with two synthetic pages served locally, cancellation kept both tabs and confirmation closed only the first. Three Node tests, syntax checks, ESLint, TypeScript, 11 Vitest tests and the build passed. No backend changes or real tab closures. Temporary installation is per profile and ends on Firefox restart. No per-tab resource attribution or Chromium extension.
- Firefox Tabs 1.1 uses the tabs permission to search all ordinary web tabs in the same profile. Manual PID links display process CPU and RSS on sortable tab rows. Firefox does not supply automatic per-tab attribution here. Five extension tests and 12 frontend tests passed along with ESLint, TypeScript and the build. An isolated Firefox test found a synthetic GitHub page in the background, linked fixture CPU and RAM and verified cancellation and individual closure. A live dashboard check confirmed GitHub results after reloading the temporary extension. No backend code changed.
- Firefox Tabs 1.2 adds local site PID import and flags repeated process totals across linked tabs. Seven extension tests, JavaScript syntax checks, ESLint, TypeScript, 12 frontend tests and the build passed. An isolated Firefox test with five synthetic tabs showed fixture CPU and RAM on just the two matching tabs. Filtering, manual linking, cancellation and individual closure passed. The test supplied site labels directly. Copying from Firefox's manager was not tested. Automatic per-tab attribution is unavailable. No accessibility settings, frontend code or backend code changed.
- Firefox Tabs 1.3 adds optional session-scoped AT-SPI estimates. Ruff, formatting, 63 backend tests, nine extension tests, JavaScript syntax checks, ESLint, TypeScript, 12 frontend tests and the build passed. Verified automatic CPU and RAM display and API reconnection in a live Firefox 162 dashboard. An isolated Firefox profile passed five-tab filtering, shared totals, manual linking and confirmed closure checks. The manager must stay open with groups expanded. Duplicate titles, unloaded tabs and unsupported layouts can lack estimates. Other Firefox versions, locales and Wayland remain unverified.
- Firefox Tabs 1.4 preserves duplicate title readings. Matching loaded tabs on the same site display per-metric bounds when individual assignment is ambiguous. Verified the filtered dashboard with repeated titles and an unloaded sibling. Ruff, formatting, 63 backend tests, syntax checks and 11 extension tests passed. No React code changed.
- Stage 5 visual follow-up added eight sidebar views, process ownership filters, CPU thread sparklines and GPU history within the existing 60-entry limit. ESLint, TypeScript, 13 frontend tests and the production build passed. Chromium and Firefox previews covered live navigation at 360, 850 and 1280 px, theme switching, process filters, keyboard chart inspection and simulated WebSocket disconnection. Synthetic snapshots supported visual review. The optional Firefox extension and the long performance run were not retested. Alerts remain outside this stage.
- Stage 5 icon follow-up confined GPU details to GPU & Graphics and added offline app icons and battery level indicators. Brand coverage is limited to mapped names and executables. ESLint, TypeScript, 13 frontend tests and the build passed. Chromium and Firefox previews verified icons, navigation, removal of the duplicate GPU panel, narrow layouts and simulated disconnects. No extension changes or performance run in this follow-up.
- Firefox Tabs 1.6 displays inline Firefox site icons with an initial fallback. All 12 extension tests and all four script syntax checks passed. An isolated Firefox profile showed four icons and one fallback across Overview, Processes and Browser Tabs with five synthetic tabs. Search and clearing passed. The existing user profile requires an extension reload. No dashboard or backend code changed in this follow-up.
- Firefox Tabs 1.7 reuses same-origin icons from the current query and includes offline fallback artwork for 35 domains. All 14 Node tests and five script syntax checks passed. In an isolated Firefox profile, a synthetic Hugging Face subdomain without a favicon displayed the bundled icon. All five fixture tabs showed images across Overview, Processes and Browser Tabs. Filtering and clearing passed. The local temporary extension was reloaded. Unmapped sites without an image retain initials. No new permissions or external requests were added.
- Firefox Tabs 1.8 groups detailed tab rows by window and keeps Overview compact. All 16 extension tests and six script syntax checks passed. An isolated Firefox profile with two windows and five synthetic tabs verified counts, independent collapse across refreshes, keyboard expansion, filtering and restoration, sorting and both detailed views. The local temporary extension was reloaded and a window control was verified. No live tab closure or process action was performed. No frontend or backend runtime changes in this follow-up.
- Stage 5 uptime follow-up uses an early pre-sleep synchronization when available to correct excess suspend time. The sidebar, Overview and CPU & RAM display local boot time. A bounded metadata query falls back to Linux uptime if timing evidence is missing or inconsistent. Ruff, formatting, 76 backend tests, ESLint, TypeScript, 14 frontend tests and the build passed. The restarted local API returned a consistent synchronized estimate. Chromium and Firefox verified local times, three viewport widths and simulated disconnection. Clock changes and missing sources were tested with fixtures. No actual suspend or clock change was triggered.
- Firefox Tabs 1.9 numbers eligible windows consecutively before filtering, including in close confirmations. All 17 extension tests and six script syntax checks passed. An isolated two-window Firefox check verified labels, search, sorting, collapse, keyboard expansion and cancellation. The local extension and dashboard were reloaded and sequential labels verified. No user tabs were closed.
- Stage 5 local launcher follow-up added a [GNOME desktop shortcut](../README.md#open-from-the-desktop) for the existing offline development servers. Bash syntax, desktop entry validation and GNOME trust metadata passed. The first asynchronous check reached only the API. A full stop and shortcut launch via GIO with a six-second wait verified both the health response and dashboard title. Reopening reused both process IDs. Closing the browser leaves services running until explicit stop or logout. Browser rendering and logout were not retested. Stage 9 packaging remains separate.
- Stage 5 [Firefox launcher integration](../firefox-tabs/README.md#desktop-launcher) adds opt-in local temporary add-on loading and session-specific API binding. An isolated Firefox 162 profile loaded the extension via the GTK picker, reused Process Manager on a second launch and returned estimates for two synthetic pages. A separate local Firefox session confirmed temporary installation. The initial isolated bus test briefly changed desktop accessibility and it was restored. Bash syntax, Ruff, six JavaScript syntax checks, 17 extension tests and three focused backend tests passed. Simulated launcher checks covered disabled integration and unchanged or changed browser PIDs. Live accessibility opt-in and full desktop restart remain unverified. Firefox UI changes, other locales and multiple profiles can require manual loading. No signed package was published.
- Stage 5 Firefox estimate recovery expands collapsed site groups at launch and queues overlapping [tab lookups](../backend/README.md#firefox-tab-estimates) within the existing client deadline. Ruff and 77 backend tests passed, including a synthetic overlapping-request test. Three simultaneous local checks returned estimates after API restart. Three visible dashboards displayed CPU and RAM. Unloaded tabs remain unavailable. New collapsed groups may require reopening the launcher. No full Firefox restart was performed.
