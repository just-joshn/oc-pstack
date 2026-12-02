### Feature

**You own the design. Plan, review, verify.** Stay in the lead.

**OpenCode V2 (Conditional):** Keep coupled work under one owner. Plan substantial work and compare or delegate independent work where useful and permitted.

1. **Trace the affected subsystem.**
2. **Choose a data shape; architect when useful.** Name the data shape and its organizing structure per **principle-model-the-domain** (a state machine over scattered booleans, a table/registry over branching, a typed model over repeated shape assumptions) before any logic is written. Run `architect` when the shape is a material design choice.
3. **Plan independent work when applicable.** For substantial work, write the throughput checkpoint as four `todowrite` items. A dimension that genuinely does not apply (single file, no fan-out) keeps its item with `n/a: <reason>` rather than being dropped:
   - **Blocking first steps.** Gates run before fan-out.
   - **Independent workstreams.** Disjoint files, services, or layers parallelize. Shared writes serialize.
   - **Shared mutable state.** Default to splitting the target (the **separate-before-serializing-shared-state** principle skill). Serialize only for real invariants.
   - **Smallest safe decomposition.** If one worker is best, name why.
4. **Would comparing alternatives help?** Ask whether the implementation admits multiple valid shapes (error handling, abstraction layer, test structure).
   - If yes: **Compare meaningful alternatives with arena** (the **arena** skill), so the runners surface the alternatives and the cross-judge guards the pick.
   - If no: **Implement or delegate with a success check.** When delegating, use your configured feature model (default `claude-opus-5-5-xhigh-fast`) with a specific scope: file paths, the named data shape, and success criteria. Pick each subagent's reasoning level for the job, per the Subagents section. No "standing by" reply that waits on a nested agent.

   Either way, make surgical edits, re-ground against the source for upstream-derived files, and port shared-primitive improvements to all consumers and verify each.
5. **Review implementation; verify on matching surface.**
6. **Inconclusive or wrong-surface?** If yes: **Flag; not a pass**. If no: continue.
7. **Keep coherent commits; follow the project's history workflow.** Use the **sequence-verifiable-units** principle skill, building, verifying, and committing each small unit before the next. Stack follow-ups.
8. **Design contested?** If yes: run **interrogate**, then after review continue to step 9. If no: go to step 9.
9. Run **Opening a PR when requested**.

Code-coupled work (one feature, one migration) goes to a single owner with the checkpoint inline. That owner fans out internally after the blocking phase. Parent-level fan-out is for slices that produce independent artifacts (audits, cross-subsystem investigations, competing experiments). Rewrite the checkpoint at phase boundaries. Spawn a fresh owner rather than chaining interrupts.

**Reply:** what you built, what you chose and why, the throughput checkpoint, open decisions. Tables for design alternatives.
