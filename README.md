<div align="center">

# Linux Insight

[![Open Live Demo](https://img.shields.io/badge/Live_Demo-087F6B?style=for-the-badge&logo=githubpages&logoColor=white)](https://danich14.github.io/linux-insight/)

**Try it in your browser with simulated data. No installation or account required.**<br>
To monitor your own Linux computer, follow the [Quick start](#quick-start).

Linux Insight tracks resource usage, processes and alerts locally, even when offline.

**Languages**<br>
![Python 3.12](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Bash](https://img.shields.io/badge/Bash-293137?logo=gnubash&logoColor=white)
![SQL](https://img.shields.io/badge/SQL-336791?logo=sqlite&logoColor=white)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS-663399?logo=css&logoColor=white)

**Frontend**<br>
![React 19](https://img.shields.io/badge/React_19-087EA4?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-087F8C?logo=tailwindcss&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white)
![Lucide](https://img.shields.io/badge/Lucide-C44239?logo=lucide&logoColor=white)
![Simple Icons](https://img.shields.io/badge/Simple_Icons-111111?logo=simpleicons&logoColor=white)
![react-markdown](https://img.shields.io/badge/react--markdown-333333?logo=markdown&logoColor=white)

**Backend & storage**<br>
![FastAPI](https://img.shields.io/badge/FastAPI-008F82?logo=fastapi&logoColor=white)
![Pydantic](https://img.shields.io/badge/Pydantic-C82F70?logo=pydantic&logoColor=white)
![Uvicorn](https://img.shields.io/badge/Uvicorn-405C77)
![psutil](https://img.shields.io/badge/psutil-3776AB)
![HTTPX2](https://img.shields.io/badge/HTTPX2-385772)
![websockets](https://img.shields.io/badge/websockets-714BB9)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)

**Platform & integrations**<br>
![Linux](https://img.shields.io/badge/Linux-252A30?logo=linux&logoColor=white)
![systemd](https://img.shields.io/badge/systemd-39434D?logo=systemd&logoColor=white)
![GNOME](https://img.shields.io/badge/GNOME-4A86CF?logo=gnome&logoColor=white)
![X11](https://img.shields.io/badge/X11-BE4C24?logo=x.org&logoColor=white)
![Firefox WebExtensions](https://img.shields.io/badge/Firefox_WebExtensions-E45519?logo=firefoxbrowser&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-252525?logo=ollama&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-5269DC?logo=googlegemini&logoColor=white)

**Development & testing**<br>
![Node.js 24](https://img.shields.io/badge/Node.js_24-377932?logo=nodedotjs&logoColor=white)
![npm](https://img.shields.io/badge/npm-CB3837?logo=npm&logoColor=white)
![uv](https://img.shields.io/badge/uv-8218AE?logo=uv&logoColor=white)
![Git](https://img.shields.io/badge/Git-F05032?logo=git&logoColor=white)
![GitHub CLI](https://img.shields.io/badge/GitHub_CLI-24292F?logo=github&logoColor=white)
![Ruff](https://img.shields.io/badge/Ruff-563D86?logo=ruff&logoColor=white)
![pytest](https://img.shields.io/badge/pytest-3076A5?logo=pytest&logoColor=white)
![ESLint](https://img.shields.io/badge/ESLint-4B32C3?logo=eslint&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-4F741B?logo=vitest&logoColor=white)
![Testing Library](https://img.shields.io/badge/Testing_Library-AE3232?logo=testinglibrary&logoColor=white)
![jsdom](https://img.shields.io/badge/jsdom-454F58)

[Interactive demo](#interactive-demo) · [Screenshots](#screenshots) · [Features](#features) · [Quick start](#quick-start) · [Tech stack](#tech-stack) · [Privacy](#privacy-and-optional-diagnostics) · [Documentation](#documentation)

</div>

![Linux Insight overview with simulated resource usage, network rates and top processes](docs/screenshots/overview.png)

## Interactive demo

[Open the live demo](https://danich14.github.io/linux-insight/) and start exploring immediately. **You can skip Quick start.** The charts update every second using simulated readings generated in your browser.

Try expanding the CPU chart on **Overview**, pausing the graphs in **CPU & RAM** or searching for Firefox in **Processes**. The demo cannot read your system, stop processes, change services or contact AI providers.

To share the demo, send the link above. For an offline copy, see the [standalone demo build instructions](frontend/README.md#offline-evaluation-demo).

## Screenshots

All views below use the same simulated system. Select an image to see it at full size.

| CPU & RAM | GPU & Graphics |
| :---: | :---: |
| [![CPU activity and memory usage](docs/screenshots/cpu.png)](docs/screenshots/cpu.png) | [![GPU utilization and engines](docs/screenshots/gpu.png)](docs/screenshots/gpu.png) |
| **Power & Thermals** | **History & Alerts** |
| [![Battery and temperatures](docs/screenshots/thermals.png)](docs/screenshots/thermals.png) | [![Resource history charts](docs/screenshots/history.png)](docs/screenshots/history.png) |

## Features

- **Live dashboard** — Follow CPU, RAM, swap and network activity every second. Inspect disk usage, drive throughput, GPU activity and available hardware sensors.
- **Process manager** — Rank applications by CPU or memory, search by name or PID and confirm before ending a process you own. The optional [Firefox extension](firefox-tabs/README.md) adds tab search and resource estimates.
- **History and alerts** — Review ten-second averages stored locally and compare resource spikes with nearby journal warnings and errors.
- **Service inspector** — Search systemd units, inspect their status and [start, stop or restart Bluetooth and CUPS](backend/README.md#services-and-logs) after confirmation.
- **Optional diagnostics** — Ask questions in English or Romanian, follow up and inspect the evidence behind an answer.

## Quick start

**Only follow these steps to monitor your own Linux computer.** To explore the interface without installing anything, [open the live demo](https://danich14.github.io/linux-insight/).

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
