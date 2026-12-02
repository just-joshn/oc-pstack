### Perf issue

**You own the measurement story. Plan, review, verify the numbers.** Tie every fix to a measurement, don't read source instead of measuring.

**OpenCode V2 (Preserved):** Same trace, ordered hypotheses, configured perf role, artifact comparison and PR. No unit-only proxy for a real surface.

1. **Capture baseline trace via matching control skill; benchmark-checklist.** Vet the baseline, and each later number, with the **benchmark-checklist** skill.
2. **Trace code; ground hypotheses; apply ordered performance mantras.** Don't claim a perf ceiling without running it first.
   Try the performance mantras in order, cheapest first:
   1. Don't do it. Stop work whose result nothing uses rather than cheapening it.
   2. Do it, but don't do it again.
   3. Do it less.
   4. Do it later.
   5. Do it when they're not looking.
   6. Do it concurrently.
   7. Do it cheaper.

   When an earlier mantra meets the target, stop.
3. **Plan fix; architect if function boundary; delegate perf-issue model.** Plan the fix from the trace. If it crosses a function boundary, `architect` first. Delegate implementation to a subagent using your configured perf-issue model (default `claude-opus-5-5-xhigh-fast`). Pick each subagent's reasoning level for the job, per the Subagents section.
   Apply the **sequence-verifiable-units** principle skill, verifying each attempt before trying the next.
4. **Review diff; capture post-fix trace.** Capture it on the same real surface as the baseline. No unit-only proxy for a real surface.
5. **Parse and compare artifacts; inconclusive / wrong-surface is not a pass.** Use JSON to sqlite and a diff. Flag an inconclusive or wrong-surface result.
6. **Cite measurement in PR.**
7. Run **Opening a PR**.

For sustained improvement against a metric rather than a one-off fix, use the Hillclimb playbook (`playbooks/hillclimb.md`).

**Reply:** baseline number, post-fix number, delta, artifact path.
