### Opening a PR

Invoked at the end of every other playbook.

**OpenCode V2 (Native):** Use the project’s PR workflow when the task calls for a PR. Opening a PR does not start babysit.

1. **Resolve the actual PR base and intended push remote.** Work from a git worktree off trunk, and keep unrelated work out of it. The base is trunk unless the change depends on another PR.
2. **Make coherent commits and inspect staged changes.** Rebase into small, landable commits. Run `/deslop`, bundled from Team Kit, over the diff before commit, and read the staged diff before each commit.
3. **Use project title and template; include actual verification and remaining checks.** When the project has its own title convention or PR template, it wins. Otherwise, title: `type(scope): subject`, naming a real symbol when one carries the change, and body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`. Verification lists what you actually ran and what checks remain.
4. **Stack follow-ups only when they depend on another PR,** by basing them on that PR's branch.
5. **Open ready after verification or draft when requested.** Use the run's PR tool with `draft: false`. Without one, use `gh pr create` without `--draft`, or `origin pr create --status open` when Origin's CLI resolves the repository. Open a draft only when the operator asks for one.
6. **Opening a PR does not start a babysit.**
