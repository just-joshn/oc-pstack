### Visual parity

**You own pixel-exact equivalence. The baseline is the spec. You do not touch it.** Equivalence is verified by image diff, not by eye.

**OpenCode V2 (Native):** Schedule component-specific ticks using V2 automations, or use an explicitly approved equivalent foreground loop if unavailable. Stop the tick when pixel diff is zero or operator stops. No harness modification, baseline tampering or restructuring to pass.

Anti-shortcut clauses, stated and held: no harness modifications, no baseline tampering, no component restructuring to make a diff pass.

1. **Establish visual baseline before migration**: a visual regression harness that screenshots the current component across its states, plus the target when matching two implementations. No baseline, no parity claim. A blocking prerequisite, not a follow-up.
2. **Baseline present and valid?** If no: **Stop; ask if baseline looks wrong**. Don't edit it. If yes: continue.
3. **Migrate one component at a time; shared primitives first; one owner per worktree.** Parallelize across worktrees, one owner per component (the **separate-before-serializing-shared-state** principle skill). Shared primitives migrate first as a blocking phase.
4. **Image diff against baseline on matching surface** via the control skill.
5. **Pixel diff zero?** If no: **Investigate pixel delta; native automation tick per component**, then diff again (step 4). Drive each component with its own native automation wake (`pstack_run` with `schedule`); disarm it when the pixel diff is zero or the operator stops. If unavailable, use a foreground loop only with the operator's explicit approval. If yes: continue.
6. Run **Opening a PR per component or safe batch**.

**Reply:** components migrated, the diff result for each, the baseline harness location, what's left.
