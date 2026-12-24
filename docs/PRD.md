# Product requirements

## User and purpose

Linux Insight helps the owner of a Linux laptop answer three questions. What is consuming resources now? What changed over time? Which observations support a diagnosis?

The initial target is one Linux Mint laptop and one local user. The interface defaults to English. Diagnostics default to Romanian and adapt to the language of the question. Source code and technical documentation use English.

## Outcomes

| ID | User outcome | Acceptance evidence |
| --- | --- | --- |
| R1 | See current CPU, RAM, swap, filesystem capacity and network activity offline | Measurements match local sources within documented sampling and rounding differences |
| R2 | Find and stop resource-heavy processes | A sortable process list shows CPU and memory with clear units and handles exiting processes |
| R3 | Understand hardware state | GPU, video memory, temperature and battery readings identify their source. Missing readings show an explicit status |
| R4 | Follow changes in real time | Live charts resume after reconnection, with gaps visible and memory bounded |
| R5 | Review recent performance | Local aggregates survive restart and expire after a configurable period, initially seven days |
| R6 | Notice sustained abnormal values | Configurable thresholds, duration and cooldown produce reproducible local alerts |
| R7 | Investigate services and logs and control eligible services | Bounded reads report access limits. Start, Stop and Restart require confirmation and system authorization |
| R8 | Ask a diagnostic question | The answer identifies measured evidence, hypotheses, gaps and next checks. The UI lists actual tool calls and outcomes |
| R9 | Use the monitor independently of AI | Monitoring, history and alerts work offline, without credentials and during API failures |

## End task (R2, stage 5)

- Let the local user select one of their own processes and choose **End task**. Show the process name and PID, warn about unsaved work and allow cancellation before sending a termination request.
- If the same process remains active, offer **Force stop** with a separate confirmation. Never escalate automatically or request elevated privileges.
- Authorize the action in the backend and bind it to the selected process instance. Reject other users’ processes, stale selections and reused PIDs. Report exit, pending termination and permission failures distinctly.
- Keep this action unavailable to AI tools and automation. Verify cancellation, denial, process exit, PID reuse and forced termination with synthetic fixtures.

## Hardware measurements (R3, stage 5)

- Show dedicated video memory (VRAM) usage and total capacity when reported. Label GPU use of shared system RAM separately. Never substitute total system RAM for VRAM capacity.
- Show battery health separately from current charge. Estimate retained capacity as 100 × full-charge capacity / design capacity using values from the same battery in matching units. Show the estimate as unavailable if either reading is missing, the units are incompatible or the design capacity is zero.
- Identify CPU, GPU, memory, storage and network hardware without exposing serial numbers or private identifiers. Display system uptime and per-logical-CPU utilization and frequency. Label the scope of reported frequencies when hardware shares a clock.
- Discover temperature and fan sensors dynamically. Show temperatures in °C and fan speeds in RPM. Distinguish a stopped fan from a missing reading.
- Calculate per-device SSD read and write throughput in bytes per second from counter deltas and elapsed monotonic time. Keep filesystem capacity separate.
- Show receive and transmit rates per interface and the reported link speed in bits per second. Interface traffic can include local transfers. Keep monitoring offline and avoid external speed tests.

## Dashboard and controls (R4, stage 5)

- Provide sidebar navigation with labeled icons, light and dark themes, adjustable colors per resource and panels that users can reorder with a pointer or keyboard. Keep values and status understandable without color.
- Expand live charts and expose each point's timestamp, value and unit on hover and keyboard focus. Preserve bounded history and mark missing measurements.
- Let each viewer choose the dashboard update interval independently. Retain the one-second default for core metrics, preserve source timestamps and keep one backend sampler across viewers.
- Show the applications using the most CPU and RAM. Keep individual process identities available for the confirmed actions in R2.

## Service controls (R7, stage 7)

- Keep inspection read-only and available without administrator authentication. Allow the local dashboard user to request Start, Stop or Restart for eligible services only. Never change startup configuration.
- Show the service, action and possible disruption before confirmation. Reject critical services in the backend. Keep service controls outside diagnostic tools and automation.
- Run the application as the current user. Let systemd enforce host policy through Polkit and the desktop authentication agent. Never collect passwords or retry with elevated privileges.

## Operating limits

- Run as the current user. Collection lasts while the manually started backend is running. Closing a tab only ends that subscription.
- Keep the dashboard and system API on loopback. Monitor a single machine. Only the confirmed R7 service actions may request system authorization. Remote control and automatic remediation remain out of scope.
- Persist aggregate metrics locally. Keep raw logs, command lines and conversations out of the performance database.
- Require explicit AI activation and a user question before external requests. Minimize outgoing data and exclude secrets and sensitive identifiers.
- Treat missing hardware, unsupported counters and permission failures as normal operating conditions.

## Performance targets

Measure on the target laptop over 30 minutes with one dashboard open, default sampling and AI disabled. Record the environment, sampling intervals, average backend CPU as a percentage of one logical CPU, peak backend RSS and observed sample gaps.

Initial targets are average backend CPU below 2% of one logical CPU, peak backend RSS below 150 MiB and a one-second cadence for core metrics. These are engineering targets pending measurement. Document deviations and their causes before adjusting them.

See the [delivery plan](PLAN.md) for milestones and the [decision log](DECISIONS.md) for technical trade-offs.
