# Architecture decision log

The following choices were accepted for the initial design. Their implementation follows the [delivery plan](PLAN.md). When a decision changes, append its replacement and identify the superseded entry.

| ID | Choice and context | Trade-off and consequence |
| --- | --- | --- |
| D01 | Use a monorepo and modular monolith for a single laptop | One backend keeps deployment simple. Enforce boundaries through imports and tests |
| D02 | Build the dashboard with React, TypeScript, Vite and Tailwind CSS | Typed components and rapid iteration require a separate frontend build. Start with Recharts and measure rendering cost |
| D03 | Use Python 3.12, FastAPI, psutil and native Linux interfaces | Python supports rapid collector development. Profile hot paths before considering Rust |
| D04 | Use Node.js 24 LTS for frontend tooling | The original system Node.js 18 is too old for the selected Vite tooling. Select Node locally to protect other projects |
| D05 | Manage dependencies with uv and npm | Separate lockfiles match the two ecosystems. Add Ruff, Pytest, ESLint and Vitest alongside the code they check |
| D06 | Use REST for queries and WebSockets for streaming | Bidirectional communication allows future subscription changes. It requires reconnect logic, bounded queues and origin validation |
| D07 | Persist aggregates in SQLite with seven-day retention by default | Embedded storage avoids a database daemon. Serialize writes and measure retention costs |
| D08 | Use one optional OpenAI Agents SDK agent with typed read-only tools | The SDK provides orchestration. Enforce budgets, filtering and trace settings in the backend |
| D09 | Start in a local browser and defer Tauri packaging | This shortens the initial feedback cycle. Desktop distribution must later manage the Python process lifecycle |
| D10 | Use scoped Codex instructions and add skills and reviewers as patterns emerge | Smaller local instructions require explicit discovery when working from the project root |
| D11 | Use short-lived Git branches and Conventional Commits | Small changes aid review. Require explicit permission before publishing or merging into main |
| D12 | Target a private GitHub repository named `DaniCh14/linux-insight` | Remote creation requires separate confirmation. Local history can progress independently |
