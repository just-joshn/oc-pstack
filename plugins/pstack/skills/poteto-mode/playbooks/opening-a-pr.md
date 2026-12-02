### Opening a PR

Invoked at the end of every other playbook.

**OpenCode V2 (Preserved):** Native shell runs gh/origin and Git. Opening ready for review does not start babysit. The source describes Opening a PR as called at the end of other playbooks; read-only and explicit-stop paths do not invent PRs.

1. **Work from git worktree off trunk; keep unrelated work out.** The base is trunk unless the change depends on another PR.
2. **Rebase small, landable commits; /deslop before commit.** Run `/deslop`, bundled from Team Kit, over the diff before commit, and read the staged diff before each commit.
3. **Title type(scope): subject; body under 40 lines; Why / What changed / Scope / Tradeoffs / Blast Radius / Verification.** When the project has its own title convention or PR template, it wins. Otherwise, title: `type(scope): subject`, naming a real symbol when one carries the change, and body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`. Verification lists what you actually ran and what checks remain.
4. **Stack follow-ups by base branch.** Base a follow-up on the branch of the PR it depends on.
5. **Open ready for review: draft: false; gh pr create or origin pr create --status open.** Use the run's PR tool with `draft: false`. Without one, use `gh pr create` without `--draft`, or `origin pr create --status open` when Origin's CLI resolves the repository. Open a draft only when the operator asks for one.
6. **Opening a PR does not start a babysit.**
