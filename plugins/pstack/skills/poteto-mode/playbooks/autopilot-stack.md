### Autopilot-stack

**OpenCode V2 (Conditional):** The same worker infrastructure as full, but no merge. Only dependent PRs stack; every tick re-reads this override. Verified + green is terminal; no pushes after handoff without explicit go.

1. **Run Autopilot-full, but do not merge.** Follow `playbooks/autopilot-full.md` with the overrides below. Record this file as the run's playbook (`pstack_run` with `update`, `playbook: playbooks/autopilot-stack.md`) and name it in the root audit's `wakePrompt`, so every tick re-reads this override and sees the no-merge rule. Ask the operator for no merge grant.
2. **Independent PRs off trunk; stack a PR only when it builds on another PR.** This is the one exception to full's rule that owners never stack. Base the dependent PR on the other PR's branch in place of trunk, per `playbooks/opening-a-pr.md`.
3. **Rebase child on parent; root on trunk; restack above changed lower PR.** In place of full's rebase onto trunk, each child PR rebases onto its parent PR's branch, and the stack root rebases onto trunk. A new head on a lower PR requires restacking every PR above it.
4. **Patch-id unchanged retains verdict; each head needs green CI.** A PR whose `git patch-id` the restack leaves unchanged keeps its verdict, and every new head still needs its own green CI.
5. **Stop at verified and green; hand PRs to operator; no pushes after handoff without go.** In place of full's merge prep and merge, stop when each PR is verified and green at its current head, then hand the PRs to the operator. After the handoff, nobody pushes without the operator's explicit go.

**Reply:** list each PR with its verdict, in place of what merged.
