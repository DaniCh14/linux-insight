# Frontend instructions

Read the [frontend guide](README.md) and the [transport design](../docs/ARCHITECTURE.md) before changing dashboard behavior.

- Use strict TypeScript and small React components. Keep HTTP and WebSocket code in the API client and subscription state in hooks.
- Share the connection across consumers. Clean up subscriptions, timers and retries on unmount. Bound chart history and render gaps for missing samples.
- Preserve backend units and timestamps. Format values for display at the UI boundary. Give loading, stale, unavailable and disconnected states distinct text.
- Default to English. Support keyboard navigation, readable contrast and text equivalents for chart values and color-coded status.
- Keep provider credentials and direct model calls out of browser code, including Vite client variables.
- Once the frontend exists, run the defined lint, TypeScript, Vitest and build commands. Check affected screens with real backend data and a disconnected backend. Record which browser checks ran.
