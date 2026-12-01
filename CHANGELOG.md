# Changelog

## Unreleased

### Added

- Bundle `/create-skill` with a validator for skill metadata, local references, and links to other skills.
- Add `pstack_history` for project-scoped session history, worker transcripts, and worktree inventory.
- Add `pstack_run schedule` for run-bound native timers and authorized MCP event watches.
- Add `bun run test:e2e:providers` to check the OpenCode catalog and verify provider access, including Claude's reported Fast speed.

### Changed

- `/setup-pstack` writes `pstack/models.json` and still reads the legacy Markdown config when JSON is absent. Setup and todo-dependent commands check that OpenCode's todo tool is enabled.
- Writable workers get separate checkouts by default. Shipping, Autopilot, and Swarm's remote path verify the repository, pushed ref, exact commit, and worker host before starting. Missing required remote placement blocks the run.
- Holds interrupt nested workers and disarm scheduled wakes. Releasing a hold requires operator approval. Arena admits only read-only judges from a confirmed different model vendor.
- Benny checks Slack verdicts against the original thread and configured triage author before acting on them.
- Pin the vendored source to `43fc4fd` and document verification against all 42 flowcharts and the remaining deployment gaps in [CONFORMANCE.md](./CONFORMANCE.md).
- The live playbook runner covers the 25 MVP scenarios by default, verifies the model before starting, and stops admitting new cases on provider quota errors. Benny remains opt-in.

### Fixed

- Recognize OpenCode 2.4.3's advertised Claude Fast mode from its underlying model ID and request settings. `/setup-pstack` distinguishes catalog availability from account entitlement.
- Keep Arena artifacts and rationales in each candidate's checkout, and assign Interrogate reviewers their configured seats.
- Make the native todo step explicit for read-only playbooks and schedule Autonomous run wakes on the run `/poteto-mode` already opened.

## 0.1.0 - 2026-12-01

Initial version of `oc-pstack`, a native OpenCode 2.4.3 server plugin based on Cursor pstack 0.15.50 and Cursor Team Kit 1.2.0.

### Added

- Run any of the 22 pstack playbooks with `/poteto-mode`, either for one task or as a persistent session mode. Playbooks use OpenCode's native to-do lists and subagents.
- Choose models and reasoning budgets by role with `/setup-pstack`. Arena, Swarm, and Interrogate use those roles for parallel attempts, delegation, and independent review.
- Place workers in the current checkout, native Git worktrees, prepared directories, or configured OpenCode hosts.
- Track runs and workers across restarts, request operator approval for gated actions, and continue runs through idle hooks, timers, or authorized MCP event watches.
- Bundle `watch-pr` for GitHub PRs and stacks, and the opt-in Benny automation pack for Slack issue triage and reproduction.
- Ship all 18 Team Kit skills and both of its agents, with upstream licenses and a reproducible record of the port's substitutions.

### Known limitations

- Benny requires an MCP server that pushes Slack message events. OpenCode 2.4.3 has no webhook trigger for `make-bot-ui`.
- Worker file edit rules do not sandbox shell commands.
- The initial end-to-end playbook runs used a single OpenAI model. See [CONFORMANCE.md](./CONFORMANCE.md) for the latest results and coverage limits.
