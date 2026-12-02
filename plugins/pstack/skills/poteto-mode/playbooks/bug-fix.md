### Bug fix

**You own this task. Plan, review, verify.** Stay in the lead; delegate investigation and the fix to subagents when useful. Pick each subagent's reasoning level for the job, per the Subagents section.

**OpenCode V2 (Native):** Use the matching control skill and record before-and-after proof. Add practical regression tests; test-first and delegation are available when useful. A stubborn investigation can use a native automation wake.

Be scientific. Every shipped line traces to runtime evidence. Belt-and-suspenders that "might help" is a hypothesis, not a fix. It does not ship. When evidence refutes a hypothesis, revert what it motivated. The smallest change the evidence justifies ships, nothing more.

1. **Reproduce it yourself on the matching surface** via the control skill (Non-negotiables), even when a debug or instrumentation protocol says to ask the user to reproduce. Ask the user only with a stated, specific reason the control surface cannot reach the target, and only after driving it as far as it goes.
2. **Reproduced?** If no: **Synthesize trigger / tighten conditions / instrument** until it fires, then reproduce again (step 1). If yes: continue to step 3.
3. **Binary-search the cause; why for regression history.** Form the candidate hypotheses, then rule them out until one survives. Seed them with a trace of the affected subsystem and the **why** skill for regression history. Each pass, take the split that cuts the most remaining problem space, get runtime evidence, eliminate. When program state is unclear, add instrumentation or logging and read it as the code runs. Don't guess. Drive a long or stubborn hunt with a native automation wake (`pstack_run` with `schedule`).
4. **Confirm surviving mechanism with runtime evidence** before any `architect` or `interrogate` fan-out.
5. **Plan substantial fixes; architect for material design choices.**
6. **Would test-first help, or did the user request it?** If yes: **tdd: failing test first**, using the **tdd** skill so the failing repro lands before the fix in git history (the **sequence-verifiable-units** principle skill). If no (the test would be expensive, integration-heavy, or unclear and the user did not ask for it): go straight to step 7.
7. **Implement the fix; delegate when useful.** When delegating, use your configured bug-fix model (default `claude-opus-5-5-xhigh-fast`) with a specific scope.
8. **Verify on the same surface.** Unit tests show branch behavior, not bug absence.
9. **Original repro now passes?** If no: **Inconclusive or wrong-surface: flag; not a pass**. If yes: **Record evidence; commit related changes coherently**, keeping practical regression tests with the fix.
10. Run **Opening a PR when requested**.

**Reply:** what was broken, root cause, fix, how you verified. Paste failing-then-passing repro output verbatim.
