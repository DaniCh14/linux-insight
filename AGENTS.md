# Linux Insight

Communicate in Romanian. Write code, documentation and Git messages in English.

## Match the task

- For questions and read-only analysis, use existing context and inspect only relevant evidence. Skip planning, Git checks and tests unless needed to answer.
- Before editing, inspect Git status and existing changes. Preserve others' work. Read applicable `AGENTS.md` files from the root through each target directory. More specific instructions take precedence.
- For stage work, confirm scope and acceptance criteria in [the plan](docs/PLAN.md). Obtain approval before starting a stage or materially changing scope. Stop at the approved boundary.
- Reuse the stage branch for all related work. If none exists, create one from up-to-date `main`. Use atomic Conventional Commits.

## Protect the user

- Keep monitoring offline and independent of optional AI diagnostics. Use synthetic data only in tests and evaluations.
- Keep secrets, databases, raw measurements and private logs out of commits, prompts and reports.
- Work as the current user. Explain and obtain approval before privilege escalation.
- Keep runtime diagnostics separate from development assistants. Delegate only when authorized.
- Never force-push, delete repositories or rewrite shared history. Verify GitHub identity without exposing credentials before remote operations. Require explicit approval to create remotes, publish or merge into `main`.

## Verify changes

- For code changes, verify the [toolchain](README.md), run relevant module checks and exercise changed entry points. Cover acceptance criteria.
- Update affected documentation using the [project index](README.md). Record stage results and limitations in the plan. Check changed links, commands and stage references. Keep secrets empty in `.env.example` and exclude private or generated files via `.gitignore`.
- Review `git status --short`, new files and both staged and unstaged diffs. Run `git diff --check` and `git diff --cached --check`.
- In delivery reports and pull requests, briefly explain changes, rationale, actual results, skipped checks and limitations.
