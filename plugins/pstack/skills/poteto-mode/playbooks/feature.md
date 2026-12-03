### Feature

**You own the design. Plan, review, verify.** Delegate implementation. Stay in the lead.

**OpenCode V2 (Conditional):** Code-coupled work has one owner. Native general cannot spawn children and default subagent depth is one; configure capable poteto-agent owners only within supported permissions/nesting. If nested spawn is not permitted, apply the original no-spawn exception: owner implements directly with the same review separation. Parent-level fan-out remains only for independent artifacts. No arena skip where source requires it.

1. **Trace the affected subsystem.**
2. **architect for the shape.** Name the data shape and its organizing structure per **principle-model-the-domain** (a state machine over scattered booleans, a table/registry over branching, a typed model over repeated shape assumptions) before any logic is written. Run `architect` to settle it.
3. **Throughput checkpoint: blocking steps; independent workstreams; shared mutable state; smallest safe decomposition.** Write the throughput checkpoint as four `todowrite` items. A dimension that genuinely does not apply (single file, no fan-out) keeps its item with `n/a: <reason>` rather than being dropped:
   - **Blocking first steps.** Gates run before fan-out.
   - **Independent workstreams.** Disjoint files, services, or layers parallelize. Shared writes serialize.
   - **Shared mutable state.** Default to splitting the target (the **separate-before-serializing-shared-state** principle skill). Serialize only for real invariants.
   - **Smallest safe decomposition.** If one worker is best, name why.
4. **Multiple valid implementation shapes?** Ask whether the implementation admits multiple valid shapes (error handling, abstraction layer, test structure).
   - If yes: **arena (mandatory when multiple shapes)**. Delegate via the **arena** skill so the runners surface the alternatives and the cross-judge guards the pick. No skip-with-reason escape, and Laziness Protocol does not override it (the gain is review separation, not lines saved).
   - If no: **Delegate code-writing using feature role.** Delegate via `pstack_spawn` with `role: "feature, refactoring"` (default policy target `claude-opus-5-5-xhigh-fast`) with a specific scope: file paths, the named data shape, and success criteria. Pick each subagent's reasoning level for the job, per the Subagents section. No "standing by" reply that waits on a nested agent.

   Either way, make surgical edits, re-ground against the source for upstream-derived files, and port shared-primitive improvements to all consumers and verify each. Commit liberally.
5. **Review implementation; verify on matching surface.**
6. **Inconclusive or wrong-surface?** If yes: **Flag; not a pass** and stop without committing or opening a PR. If no: continue.
7. **Rebase into small, ordered commits; stack follow-ups.** Use the **sequence-verifiable-units** principle skill, building, verifying, and committing each small unit before the next. Stack follow-ups.
8. **Design contested?** If yes: run **interrogate**, then after review continue to step 9. If no: go to step 9.
9. Run **Opening a PR**.

Code-coupled work (one feature, one migration) goes to a single owner with the checkpoint inline. That owner fans out internally after the blocking phase. Parent-level fan-out is for slices that produce independent artifacts (audits, cross-subsystem investigations, competing experiments). Rewrite the checkpoint at phase boundaries. Spawn a fresh owner rather than chaining interrupts.

**Reply:** what you built, what you chose and why, the throughput checkpoint, open decisions. Tables for design alternatives.
