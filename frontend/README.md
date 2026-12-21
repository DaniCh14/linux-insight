# Linux Insight frontend

The English dashboard displays a local snapshot of CPU, RAM, swap, root filesystem usage and per-interface traffic. Monitoring needs no external services or AI credentials.

## Run locally

Select Node.js 24 and npm using the [environment instructions](../README.md). Start the [backend](../backend/README.md) in one terminal. In a second terminal, run the following from the repository root.

```bash
cd frontend
npm ci
npm run dev
```

Open [the dashboard](http://127.0.0.1:5173/). Installation requires registry access or a populated npm cache. Once installed, both servers can run offline. Stop each with Ctrl+C.

Select **Refresh** to request a snapshot. When CPU or network rates are warming up, the dashboard requests one more snapshot after a second. It labels a snapshot stale after 30 seconds. On failure it retains any previous readings with a warning. Start the API and select **Retry** to recover.

Each timestamp uses UTC. Hover over it for the full timestamp. Memory usage is total minus available. Root disk usage comes directly from the API because reserved blocks affect available space. Sizes use binary units. Receive and send rates include loopback as a separate row.

## Verify

From this directory, run the following commands.

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

Open [the production preview](http://127.0.0.1:4173/) with the backend running. Check the four resource cards and network table. Stop the API, select **Refresh** and verify the stale warning. Reload to check the empty disconnected state. Restart the API and retry.

## Source layout

| Path under `src/` | Responsibility |
| --- | --- |
| `api/` | HTTP requests and timeout |
| `types/` | Response validation and inferred TypeScript types |
| `hooks/` | Snapshot lifecycle and cleanup |
| `components/` | Resource cards, units, timestamps and network table |
| `pages/` | Dashboard and synthetic Vitest cases |
| `styles/` | Tailwind CSS and shared styles |

See the [architecture](../docs/ARCHITECTURE.md) for transport rules and [frontend instructions](AGENTS.md) for implementation checks.
