# Changelog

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
- End-to-end playbook runs used one OpenAI model. See [CONFORMANCE.md](./CONFORMANCE.md) for the results and coverage limits.
