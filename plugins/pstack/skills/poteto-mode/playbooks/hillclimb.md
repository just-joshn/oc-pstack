### Hillclimb

**You own the metric and the experiment's integrity. Supervise and review. Delegate the attempts.** For sustained, iterative improvement of one measurable thing against a target. A one-off fix is Bug fix or Perf issue. This is the loop.

**OpenCode V2 (Preserved):** Same frozen measurement harness, decision.tsv, one hypothesis per attempt, keep/revert and stop policy. If no workload reproduces the symptom, fix the repro first. Correctness and simplicity outrank the number.

Core discipline: one change, one measurement, keep or revert. Never stack untested changes, and never claim a win from code inspection (the **prove-it-works** principle skill).

1. **Ground workload and architecture; select reproducing case.** Trace the target, name the realistic workload dimensions that can move the result (data size, history, state, concurrency), and select a case that reproduces the user's complaint. If no case reproduces it, fix the repro instead of hillclimbing.
2. **Fix one metric, direction and stop predicate.** The direction is what counts as better; the stop predicate is checkable and pairs a target with a floor on attempts so a lucky early win can't end the run (the example "at least 50% better than baseline and at least 10 iterations" is this shape). Use the user's numbers when given, otherwise agree them.
3. **Build measurement harness; prove sensitivity; freeze** (the **build-the-lever** principle skill). Run contrasting realistic workloads and confirm the target case reproduces the symptom while easier cases separate as expected. If the harness cannot distinguish them, revise the workload or metric. Vet the harness with the **benchmark-checklist** skill before you freeze it, and make it print its error count and a count of the work done. Once frozen, one repeatable command emits the metric, sampled enough to clear the noise (median of N, not a single run). Record the baseline metric and a green run of the regression gate (the tests that must keep passing) before any change.
4. **Open decision.tsv via show-me-your-work** (the **show-me-your-work** skill). One row per attempt: id, hypothesis, change, before, after, delta, tests, verdict (kept or reverted), note. Read it before each attempt. Keep it out of the tree (gitignored).
5. **Ground one hypothesis in architecture** using the model from step 1, so it names a specific mechanism ("defer X off the boot path because it blocks first paint"), not "try memoizing something". For a perf metric, order hypotheses by the performance mantras in step 2 of the Perf issue playbook (`playbooks/perf-issue.md`). Borrow only their order, not that step's stop rule.
6. **One hypothesis per iteration: measure, change, measure, test.**
   - Hand the change to a subagent using your configured hillclimb model (default `claude-opus-5-5-xhigh-fast`) with a tight scope. Pick each subagent's reasoning level for the job, per the Subagents section. Supervise and review the diff rather than typing it (the **guard-the-context-window** principle skill). When several independent hypotheses are live, fan them to parallel subagents, each in its own worktree (the **separate-before-serializing-shared-state** principle skill).
   - Measure before and after with the frozen harness, and run the regression gate.
   Each iteration ends in a check before the next begins (the **sequence-verifiable-units** principle skill). If the run is unattended, borrow only the wake mechanism from the Autonomous run playbook (`playbooks/autonomous-run.md`), not its stop rule.
7. **Improved and correct?** Improved means the metric moves past noise; correct means the gate stays green.
   - If yes: **Keep and commit accepted win.** One commit per accepted fix, staging only the files you changed (`git add <files>`, never `-A`), and log the row.
   - If no: **Revert; log rejected attempt.** Revert the change in full. A tweak that "might help" is not kept.
8. **Predicate met or remaining ideas marginal?** Don't quit while cheap untried hypotheses remain. If yes: go to step 10. If no: step 9.
9. **Push past plateau; pivot category; never relax predicate.** On a stall, several rejects in a row, pivot category, combine near-misses, re-read the source, or try something more radical, then return to step 5. Correctness and simplicity outrank the number. Revert a win that breaks behavior, and keep a simplification that holds the number (the **laziness-protocol** principle skill). If you are stuck, surface it instead of spinning.
10. Run **Opening a PR with accepted commits** stacked in the order they landed.

**Reply:** the metric and target, baseline to final with the percent delta, iterations run (kept vs reverted), each accepted fix on one line, the `decision.tsv` path, and the best idea you would try next if pushed further.
