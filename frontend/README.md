# Linux Insight frontend

The dashboard will run in a local browser. Its first screen will display CPU, memory, storage and network measurements from the backend. English is the default interface language.

## Development

Stage 3 introduces React, TypeScript, Vite, Tailwind CSS and Vitest. Use the [root environment instructions](../README.md) to select Node.js and npm. The first frontend change will add the package manifest, npm lockfile, development commands and test commands here.

## Planned source layout

| Path under `src/` | Responsibility |
| --- | --- |
| `api/` | HTTP requests and WebSocket lifecycle |
| `types/` | Types matching backend response schemas |
| `hooks/` | React subscriptions and bounded sample history |
| `components/` | Reusable layout, metric displays and charts |
| `pages/` | Dashboard, processes, history, services, assistant and settings as delivered |
| `styles/` | Shared visual tokens and base styles |

Keep Vitest tests beside their subjects. Test the user-visible transitions between loading, fresh data, stale data and reconnecting. Use the [architecture](../docs/ARCHITECTURE.md) for transport rules and [frontend instructions](AGENTS.md) for implementation checks.
