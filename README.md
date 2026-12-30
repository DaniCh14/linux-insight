<div align="center">

# Linux Insight

**A Linux system monitor that runs locally and works offline.**

Track resource usage, find busy processes and investigate alerts in your browser.

![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Bash](https://img.shields.io/badge/Bash-293137?logo=gnubash&logoColor=white)

[Features](#features) · [Quick start](#quick-start) · [Tech stack](#tech-stack) · [Privacy](#privacy-and-optional-diagnostics) · [Documentation](#documentation)

</div>

## Features

- **Live dashboard** — Follow CPU, RAM, swap and network activity every second. Inspect disk usage, drive throughput, GPU activity and available hardware sensors.
- **Process manager** — Rank applications by CPU or memory, search by name or PID and confirm before ending a process you own. The optional [Firefox extension](firefox-tabs/README.md) adds tab search and resource estimates.
- **History and alerts** — Review ten-second averages stored locally and compare resource spikes with nearby journal warnings and errors.
- **Service inspector** — Search systemd units, inspect their status and [start, stop or restart Bluetooth and CUPS](backend/README.md#services-and-logs) after confirmation.
- **Optional diagnostics** — Ask questions in English or Romanian, follow up and inspect the evidence behind an answer.

## Quick start

Use Linux with Git, [Python 3.12](.python-version), uv, [Node.js 24 LTS](.nvmrc) and npm. The first install needs internet access or populated package caches. Monitoring works offline after setup.

Clone the repository if you do not already have a copy.

```bash
git clone https://github.com/DaniCh14/linux-insight.git
cd linux-insight
```

**1. Start the API** from the repository root.

```bash
cd backend
uv sync --locked --python 3.12
uv run --offline --locked python -m app.api.main
```

**2. Start the dashboard** in a second terminal from the repository root.

```bash
cd frontend
npm ci
npm run dev
```

**3. Open [Linux Insight](http://127.0.0.1:5173/)** and press **Ctrl+K** to jump between views. If the dashboard cannot connect, check the [API health endpoint](http://127.0.0.1:8000/api/v1/health). Stop each server with **Ctrl+C**.

## Tech stack

| Component | Languages | Tools and responsibilities |
| --- | --- | --- |
| [Backend](backend/) | Python | FastAPI serves Linux measurements over HTTP and WebSocket. SQLite stores local history. |
| [Dashboard](frontend/) | TypeScript, HTML, CSS | React renders live charts and controls. Vite runs the development server and builds the dashboard. |
| [Firefox extension](firefox-tabs/) | JavaScript | Firefox WebExtensions APIs expose tabs and windows to the dashboard. |
| [Desktop launcher](linux-insight) | Bash | systemd user services run the API and dashboard. curl checks readiness before the browser opens. |

## Privacy and optional diagnostics

**AI is off by default.** Monitoring, history and alerts work without an account or API key. The API listens on `127.0.0.1`. Other local processes can read measurements without authentication.

To enable diagnostics, open **Settings → AI Settings** and choose a provider.

| Provider | Where it runs | What you need |
| --- | --- | --- |
| Ollama | Locally, including offline | An installed Ollama model |
| Google Gemini | Google Cloud | Internet access and a backend API key. Usage may incur charges. |

Gemini sends your question, eligible conversation context and relevant system summaries to Google. Review the [diagnostics and privacy guide](backend/README.md#optional-diagnostics) before enabling it. Keep secrets out of questions and Git.

## Open from the desktop

On GNOME with a systemd user session and curl, install the dependencies from [Quick start](#quick-start) once. Run the following from the repository root to create a desktop shortcut.

```bash
./linux-insight install
```

Double-click **Linux Insight** or run `./linux-insight`. The launcher reuses running servers. Closing the browser leaves managed services running until logout. To stop them earlier, choose **Stop Linux Insight** where available or run `./linux-insight stop`. If you move the project, remove the old shortcut and reinstall it.

On X11 with Firefox as the default browser, choose **Enable Firefox tabs** to load the temporary extension and connect CPU and RAM estimates. This enables desktop accessibility. Review the [Firefox setup and permissions](firefox-tabs/README.md#desktop-launcher) or choose **Skip** to leave accessibility unchanged.

## Check the development environment

Install the tools listed in [Quick start](#quick-start) with your preferred user-level version manager. Use GitHub CLI for remote operations. The optional Intel Vulkan heap reading requires `vulkaninfo`.

<details>
<summary>Activate the toolchain on the original development laptop</summary>

Run this in the current Bash session before starting Codex or running development commands.

```bash
export PATH="$HOME/.local/share/linux-insight-tools/toolchain/bin:$PATH"
```

</details>

Verify the selected tools from the repository root.

```bash
git --version
python3 --version
uv --version
uv python find --offline --system
node --version
npm --version
```

## Documentation

| Topic | Guides |
| --- | --- |
| Setup and configuration | [Backend](backend/README.md) · [Frontend](frontend/README.md) · [Firefox extension](firefox-tabs/README.md) · [Environment variables](.env.example) |
| Monitoring | [Hardware and processes](backend/README.md#hardware-and-processes) · [History retention and alert rules](backend/README.md#local-history-and-alerts) |
| Design | [Requirements](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Decision log](docs/DECISIONS.md) |
| Progress | [Development plan and verification results](docs/PLAN.md) · Stage 8 covers conversational diagnostics |

## Contributing

Read the [project instructions](AGENTS.md) before making changes. Use one branch per approved stage and make atomic Conventional Commits. Review the diff, run the relevant checks and record results before requesting publication. Keep private measurements, logs and credentials out of Git.
