# Linux Insight frontend

The English dashboard streams local measurements of CPU, RAM, swap, root filesystem usage and per-interface traffic. Monitoring needs no external services or AI credentials.

## Run locally

Select Node.js 24 and npm using the [environment instructions](../README.md). Start the [backend](../backend/README.md) in one terminal. In a second terminal, run the following from the repository root.

```bash
cd frontend
npm ci
npm run dev
```

Open [the dashboard](http://127.0.0.1:5173/). Installation requires registry access or a populated npm cache. Once installed, both servers can run offline. Stop each with Ctrl+C.

The dashboard opens one WebSocket directly to the loopback API. CPU, RAM, swap and network update every second. The disk card retains its last reading for 30 seconds. The four usage charts, logical CPU sparklines and GPU charts show up to 60 entries in arrival order, including gaps. All live charts use the shared CPU snapshot time for horizontal positions and inspection. The source timestamp on each card still shows when its reading was taken. A missing value breaks its line. A connection interruption, a backward clock change or an incoming interval over 1.5 seconds inserts a gap. Reloading clears these live charts. Saved averages remain available.

After five seconds without updates, the dashboard marks the data stale and reconnects. A failed connection leaves the previous readings visible. Retries start after one second and double up to 30 seconds. Select **Refresh** or **Retry** to reconnect immediately.

Measurement timestamps use UTC. The sidebar and Overview show estimated boot time in browser local time next to uptime, including suspend time. On CPU & RAM, expand CPU model & scaling policies for boot time. Hover over the start time for the source and full date. Memory usage is total minus available. Root disk usage comes directly from the API because reserved blocks affect available space. Sizes use binary units. Receive and send rates include loopback as a separate row.

## Explore the dashboard

Use **Quick jump** (Ctrl+K or Cmd+K) to filter page names. Enter opens the first match and Escape clears the search. The arrow beside the brand collapses the desktop sidebar to icons or hides navigation on small screens. In the collapsed desktop sidebar, hover over an icon or tab to it to see its label on the right. The gear opens Settings. The expanded desktop footer shows local sample time and the fraction of the day elapsed.

While live, the sidebar alert badge reads a ten-second history range every ten seconds and shows the count of recent session events when nonzero, up to 20.

- **Overview** shows CPU, RAM, swap and root capacity charts. Hover or focus a chart and use Left, Right, Home or End to inspect UTC time and percentage. Network link speed uses decimal Mb/s. Traffic and SSD throughput use binary bytes per second.
- **History & Alerts** polls every 10 seconds while open. Choose Last hour (default), Last 24 hours or Last 7 days for a rolling window. For a fixed interval, select Custom range, enter From and To in browser local time and choose Apply range. The earliest custom start is 24 December 2026 at 00:00 local time. The end is exclusive and the maximum span is 31 days. Alerts, recorded times and chart tooltips use browser local time. Each chart shows up to 360 averages, labeled with the last recorded window end in each group. All four charts start at the first saved observation in the interval. Missing values leave that position empty. Horizontal distances reflect elapsed time, including interruptions. After a clock reversal, live charts use arrival order until the reversal leaves the visible window. The compact session summary shows the recent alert count. Select **Alert rules** to expand or collapse recent events and active rules for the current backend session. The count on the button is the number of rules. CPU, RAM, swap and root disk use cyan, green, orange and purple respectively. Both lines and shaded areas break at recording gaps. See [backend settings](../backend/README.md#local-history-and-alerts).
- **AI Settings** in Settings and the controls in Diagnostics share the same saved model and **Enable AI** switch. Select a local Ollama model, Gemini 3.1 Flash-Lite or Gemini Helium (Google cloud) to save it automatically for the next question. For Gemini, **Reasoning** saves a separate preference for each model. Minimal favors speed. Higher levels allow more reasoning before the first words appear. Open **Settings** in the Diagnostics header to enable AI, refresh models or test the connection. **Refresh models** detects installations and removals. **Test connection** checks the selected provider and model without generating text. If another window changes the selection, refresh before submitting. Changes persist across restarts. Switching off prevents new requests and does not cancel work already submitted.
- **Diagnostics** accepts general, system and mixed questions while monitoring is live. Choose the model and any available reasoning level inside the question box. The privacy notice below it changes with the provider. **Gemini configured** means a key is available. **Test connection** verifies access. Select a row under **Quick checks** to fill an editable Romanian draft. Press Enter to submit or Shift+Enter to insert a line break. Line breaks become spaces when sent. Try “What is RAM?” or “How much RAM do I have available and what does it do?” Choose **Ask Ollama** for local inference or **Ask Gemini** to send the question, eligible context and relevant summaries to Google. Gemini requires a backend API key and may incur charges. Answers appear progressively in a separate result card. The dashboard waits without a generation deadline. Choose **Stop** to cancel, even if monitoring disconnects. Any text already received stays visible and is excluded from follow-up history. Markdown headings, emphasis, lists and code are formatted locally. Links appear as text and remote images and raw HTML are disabled. If Ollama or Gemini stops early or the connection breaks, the text received so far stays visible above any available evidence with an **Incomplete answer** warning. Only completed answers enter conversation history. When tools run, check the timestamped evidence below the answer. Follow-ups include up to two previous exchanges from this tab, even after switching pages. The dashboard excludes previous exchanges when changing providers. **New chat** or a tab reload clears the context, draft and latest result. Editing clears the displayed answer. Leaving the view keeps pending requests alive. Review [privacy and model limits](../backend/README.md#optional-diagnostics) before asking. Leave out personal information and secrets.
  With **Ask Ollama**, try “Ce aplicații consumă cel mai mult CPU și RAM?” or “Cât RAM ocupă Firefox?”. To look outside the ranking, copy a PID from **Processes** and ask “Ce face PID 1234?” with that number. Check the timestamp because PIDs can be reused. Unknown applications appear by PID only.
  For GPU questions, try “De ce lucrează așa mult GPU-ul meu?” and check **Tool activity & evidence** under the answer. Both providers can use engine activity and a higher peak from the last 30 seconds. Only Ollama gets recognized application labels when Intel DRM exposes activity by client. Compare the result with **GPU & Graphics** while pausing the suspected workload. See [diagnostic coverage](../backend/README.md#optional-diagnostics).
- **Services** loads services on demand. Filter by state, search names or descriptions, sort by a heading and select a row to open the side panel. **Refresh details** updates the main PID, unit memory, active duration and unit file information on demand. A dash marks an unavailable value. Press Escape or use the close button to return. **Reload services** updates the full list. Bluetooth and CUPS offer Start, Stop and Restart where applicable. Review the exact action and service before confirming. Interrupting Bluetooth can disconnect input devices. CUPS changes can interrupt printing. Linux may ask for authentication. Check the refreshed state after an action. See [backend limits](../backend/README.md#services-and-logs).
- **Warnings & errors** in service details shows the last hour for that service. In **History & Alerts → Alert rules**, expand **Nearby warnings & errors** for events within five minutes of an alert. Timing alone does not establish a cause. Each expansion filters the newest 200 accessible events to warning priority or higher and shows summaries without raw text.
- **Processes** filters by All, Firefox Tabs, System (other owners) or User (your account). It ranks the top five applications by CPU and RSS. Process rows and rankings use bundled Simple Icons for recognized application names and executables, with Lucide category icons as a fallback. Icons are display hints and do not verify identity. RSS sums can count shared pages more than once. Every readable process, including each child, keeps a separate row. Search by application name, Linux process name, executable basename, PID, X11 window title or media hostname. [Try a YouTube search](http://127.0.0.1:4173/#processes?search=YouTube) in the preview. Media and window matches identify the host process and hide its stop button. Without the extension a background tab needs a reported media session to appear by website name. If none appears, start playback or move the tab to a separate window. Load [Linux Insight Tabs for Firefox](../firefox-tabs/README.md) to search ordinary web tabs by title or hostname and close them separately. The [session bridge](../firefox-tabs/README.md#automatic-estimates-for-one-firefox-session) shows automatic Firefox estimates and per-tab ranges for loaded tabs sharing a site and title. Use **Import site PIDs** with site labels from Shift + Esc or **Link PID** for a single tab. Rows marked **Shared PID** repeat the same CPU and RAM totals. Select End task, check the process name and PID, then confirm in the dialog. The browser, dashboard server and API must run under the same ordinary Linux account. Cancel leaves the process alone. A pending termination allows a separately confirmed Force stop for the same instance for up to 60 seconds. Both actions can lose unsaved work.
  The **Firefox Tabs** filter groups tabs by window. Select a window header to toggle its rows. Search expands matching groups and sorting applies within each window. Without the extension, this view shows setup guidance.
- **CPU & RAM** groups performance and efficiency cores when Linux exposes both classes and sibling lists. Group and core percentages average their logical CPU readings. Core clocks average sibling frequencies. Otherwise the view shows aggregate CPU activity and individual logical CPUs. Expand the details for clock speeds, scaling policies, memory modules and RAM and swap histories. The i9-13900H cache and base power are static specifications.
- **GPU & Graphics** shows GPU utilization, average and peak, shared resident memory and available engine percentages. The average counts consecutive copies of a GPU sample once. Expand graphics memory details for source limitations and VRAM. The Iris Xe label uses PCI ID 8086:A7A0.

Both panels offer 15, 30 and 60 second windows. Pause freezes the current view while the shared stream continues. Resume returns to the latest data. A clock reversal starts a new window on these panels.

- **Storage & Disks** opens **Storage & Network**. The left column shows root filesystem usage and selected drive activity. Changing drives keeps the root partition fixed. Drive capacity uses decimal GB or TB. The right column shows link speed, carrier state and transfer rates. Connected means the interface has a carrier and does not guarantee internet access. Use the device names to switch between available drives or adapters. Pause freezes this view while sampling continues. Illustrations are representative. The WD drive form factor and MediaTek Wi-Fi specifications are display labels for the matching model and PCI ID from the design reference. Missing details show as unavailable.
- **Power & Thermals** shows battery readings, fans and temperatures. Select Processor, GPU, Storage (NVMe SSD for NVMe-only readings), System or Other to inspect a group. Use °C or °F to switch all temperature readings and the scale. The summary prefers CPU package, Tctl or Tdie, GPU edge and storage composite readings. Otherwise it shows the highest available temperature in each group. Hover over a row for its original hwmon name. System includes recognized ACPI zones, Wi-Fi adapters, motherboard, chipset and VRM sensors. Unknown sources appear under Other. Empty groups stay hidden. The battery icon reflects charge level when available. The heart marks battery health. Hover over the battery for its name and sample time. It does not indicate whether external power is connected. Temperature bars use a fixed 0–100 °C scale and do not indicate safety thresholds. Read the [source limitations](../backend/README.md#hardware-and-processes) before comparing GPU usage between tools.
- **Settings** changes the tab's display interval to 1, 2, 5 or 10 seconds. The socket still receives each tick, so intentional skips preserve continuity. Choose one of six theme-aware colors per chart and move panels using the arrow buttons with a pointer or keyboard. Toggle the theme in the sidebar. Reload resets preferences.

## Verify

From this directory, run the following commands.

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

Open [the production preview](http://127.0.0.1:4173/) with the backend running. Check the four charts, timestamps and network table. Stop the API and verify the disconnected warning with stale readings. Restart the API and check automatic recovery with a break in the charts. Stop the API again and reload to check the empty disconnected state.

## Source layout

| Path under `src/` | Responsibility |
| --- | --- |
| `api/` | WebSocket subscription and validation |
| `types/` | Response validation and inferred TypeScript types |
| `hooks/` | Bounded history, retries and cleanup |
| `components/` | Resource cards, charts, units, timestamps and network table |
| `pages/` | Dashboard and synthetic Vitest cases |
| `styles/` | Tailwind CSS and shared styles |

See the [architecture](../docs/ARCHITECTURE.md) for transport rules and [frontend instructions](AGENTS.md) for implementation checks.
