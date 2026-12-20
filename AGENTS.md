# Linux Insight project instructions

Linux Insight is a local Linux laptop monitor with optional AI diagnostics. Communicate with the owner in Romanian. Write code, documentation and Git messages in English.

## Start a task

1. Read [the plan](docs/PLAN.md) and identify the approved stage and acceptance criteria. Propose material changes and wait for approval before implementation. Stop at the agreed stage boundary.
2. Inspect Git status and existing work. Read every applicable `AGENTS.md` from the repository root through each target directory, including when starting Codex at the root. Apply the most specific guidance within its scope.
3. Read the relevant documents below. Prefer existing patterns. Introduce modules, dependencies and automation only for concrete needs.
4. Work in small, verifiable increments. Explain important decisions and their trade-offs to the owner.

## Use tokens efficiently

- Read applicable instructions in full. Focus other reading on relevant sections and reuse unchanged context. Revisit code when it changes or a question remains.
- Prefer concise command output. Expand details around failures or uncertainties without hiding errors or exit status.
- Scale tests to the complexity and risk of the change. Always cover applicable acceptance criteria and required checks.
- Keep progress updates and delivery reports brief. Summarize decisions, results and limitations without repeating logs or diffs.

## Documentation ownership

| Document | Consult when | Update when |
| --- | --- | --- |
| [Project README](README.md) | Setting up or running the project | Prerequisites, common commands or shipped features change |
| [Frontend README](frontend/README.md) | Working on the browser interface | Client setup, tests, build or layout changes |
| [Backend README](backend/README.md) | Working on Linux access or the API | Dependencies, commands, data sources or API usage change |
| [Product requirements](docs/PRD.md) | Scoping features or acceptance criteria | Approved product outcomes or limits change |
| [Architecture](docs/ARCHITECTURE.md) | Changing contracts, module boundaries or data flow | Interfaces, ownership or dependencies change |
| [Delivery plan](docs/PLAN.md) | Starting and finishing each stage | Milestones, acceptance evidence or remaining limitations change |
| [Decisions](docs/DECISIONS.md) | Choosing technologies or revisiting trade-offs | A significant choice is accepted or superseded |
| [Environment example](.env.example) | Reading or introducing configuration | Settings or defaults change. Use empty secret values |
| [Git exclusions](.gitignore) | Adding tools, storage or generated files | A private or generated path needs exclusion |

## Boundaries

- Keep monitoring functional offline and independent of AI. Use real measurements in production. Confine synthetic data to tests and evaluations.
- Work as the current user. Explain and obtain approval for any required privilege escalation.
- Keep secrets, local databases, raw measurements and private logs out of commits, prompts and reports.
- Keep the runtime diagnostic agent separate from Codex development assistants. Delegate only independent complex tasks with explicit outputs when authorized. Add a reusable skill when a procedure is established.

## Verify and deliver

- Check the active toolchain using the [root setup](README.md). Run applicable module checks and exercise the changed entry points. For documentation changes, check local links, stage consistency and command accuracy.
- Review `git status --short`, the diff and the staged diff. Run `git diff --check` and `git diff --cached --check`. Inspect new files explicitly.
- Use short-lived branches such as `feat/cpu-collector` and atomic Conventional Commits. Preserve existing work and history. Never force-push, delete repositories or rewrite shared history.
- Verify GitHub identity without exposing credentials. Obtain explicit approval before remote creation, publication or merging into `main`.
- Report what changed, why, how, affected components, actual check outcomes and limitations. Use the same structure for pull requests. Identify unrun checks and avoid claiming unverified results.
