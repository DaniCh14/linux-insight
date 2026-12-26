# Linux Insight

Linux Insight is a local system monitor for a Linux laptop. It shows live measurements, processes and available sensors in a browser. Local history and alerts work offline. The dashboard can inspect systemd services and journal events locally. Optional [conversational diagnostics](backend/README.md#optional-diagnostics) support local Ollama and optional Google Gemini and are off by default.

**Stage 8 — Conversational diagnosis.** After environment setup, follow the [backend guide](backend/README.md) to start the API and the [frontend guide](frontend/README.md) to open the React dashboard in a second terminal. Explore live resource charts, storage and network rates, process rankings and hardware across ten sidebar views. Choose an installed Ollama model, Gemini 3.1 Flash-Lite or Gemini Helium under **Settings → AI Settings** or **Diagnostics**. Open **Diagnostics** to ask general or system questions in Romanian or English, follow up and review tool activity. Open **Services** to inspect services and recent warnings or [control Bluetooth and CUPS](backend/README.md#services-and-logs). Open **History & Alerts** to review ten-second averages and recent alerts. See [retention and alert settings](backend/README.md#local-history-and-alerts). Confirm process actions directly in the dashboard. The API checks local ownership automatically. See the [development plan](docs/PLAN.md) for verification results and later stages.

## Open from the desktop

On GNOME with a systemd user session, install the dependencies once with the [backend](backend/README.md) and [frontend](frontend/README.md) setup commands. Run `./linux-insight install` from the project root once. Double-click **Linux Insight** on the desktop or run `./linux-insight`. The launcher uses curl to check both local servers before opening the [dashboard](http://127.0.0.1:5173/) in your default browser. It works offline and reuses running servers.

On X11 with Firefox as the default browser, choose **Enable Firefox tabs** to [load the local extension and connect CPU and RAM estimates](firefox-tabs/README.md#desktop-launcher). The launcher remembers this choice, reloads the temporary add-on after Firefox restarts and uses two Firefox windows for the dashboard and Process Manager. It reuses existing windows when available. Choose **Skip** to continue without automatic Firefox integration.

Closing a tab leaves the services running until logout. Use **Stop Linux Insight** where desktop actions are supported, or run `./linux-insight stop` from the project root. This stops only the services managed by the launcher. If you move the project, remove the old shortcut and reinstall it.

## Check the development environment

Use Linux with Git, Python 3.12, uv, Node.js 24 LTS and npm. The Python series is recorded in [.python-version](.python-version) and the tested Node release in [.nvmrc](.nvmrc). GitHub CLI is used for remote operations.

On the original development laptop, the project tools live under the user's local data directory. Activate them in the current Bash session before starting Codex or running development commands.

```bash
export PATH="$HOME/.local/share/linux-insight-tools/toolchain/bin:$PATH"
```

On another machine, install the matching tools with your preferred user-level version manager. From the repository root, verify the selected tools.

```bash
git --version
python3 --version
uv --version
uv python find --offline --system
node --version
npm --version
```

The [configuration example](.env.example) describes defaults. The collectors work offline. The optional Intel Vulkan heap reading uses a locally installed vulkaninfo. Ollama works offline without credentials. [Gemini setup](backend/README.md#optional-diagnostics) requires internet access and a backend API key.

## Navigate the project

| Area | Start here |
| --- | --- |
| Product scope, privacy and performance goals | [Requirements](docs/PRD.md) |
| Module boundaries and data flow | [Architecture](docs/ARCHITECTURE.md) |
| Approved choices and trade-offs | [Decision log](docs/DECISIONS.md) |
| Backend and Linux data sources | [Backend guide](backend/README.md) |
| Browser dashboard | [Frontend guide](frontend/README.md) |
| Individual Firefox tabs | [Optional Firefox extension](firefox-tabs/README.md) |
| Codex workflow, checks and documentation rules | [Project instructions](AGENTS.md) |

Use one branch per approved stage and separate changes into atomic commits. Check the diff, run applicable checks and record actual results before requesting publication. Keep private measurements, logs and credentials out of Git.
