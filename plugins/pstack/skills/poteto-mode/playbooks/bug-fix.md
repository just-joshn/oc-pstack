### Bug fix

**You own this task. Plan, review, verify.** Delegate investigation and the fix to subagents, stay in the lead. Pick each subagent's reasoning level for the job, per the Subagents section.

**OpenCode V2 (Native):** Use bundled control skill on the actual target. A stubborn investigation uses a native automation wake-up rather than Cursor /loop. Ask the user to reproduce only after exhausting reachable control surface with a specific limitation. Original TDD staging and failing-before proof requirements stay intact.

Be scientific. Every shipped line traces to runtime evidence. Belt-and-suspenders that "might help" is a hypothesis, not a fix. It does not ship. When evidence refutes a hypothesis, revert what it motivated. The smallest change the evidence justifies ships, nothing more.

1. **Reproduce it yourself on the matching surface** via the control skill (Non-negotiables), even when a debug or instrumentation protocol says to ask the user to reproduce. Ask the user only with a stated, specific reason the control surface cannot reach the target, and only after driving it as far as it goes.
2. **Reproduced?** If no: **Synthesize trigger / tighten conditions / instrument** until it fires, then reproduce again (step 1). If yes: continue to step 3.
3. **Binary-search the cause; why for regression history.** Form the candidate hypotheses, then rule them out until one survives. Seed them with a trace of the affected subsystem and the **why** skill for regression history. Each pass, take the split that cuts the most remaining problem space, get runtime evidence, eliminate. When program state is unclear, add instrumentation or logging and read it as the code runs. Don't guess. Drive a long or stubborn hunt with a native automation wake (`pstack_run` with `schedule`).
4. **Confirm surviving mechanism with runtime evidence** before any `architect` or `interrogate` fan-out.
5. **Plan fix; architect if crossing function boundary.** If the fix crosses a function boundary, run `architect` first.
6. **Cheap local test path?** If yes: **tdd: failing test first**, using the **tdd** skill for the failing-test-first cadence. If no (**skip expensive / unclear test**: the test would be expensive, integration-heavy, or unclear): go straight to step 7.
7. **Delegate implementation; bug-fix model.** Delegate implementation via `pstack_spawn` with `role: "bug-fix"` (default policy target `claude-opus-5-5-xhigh-fast`) with a specific scope.
8. **Verify on the same surface.** Unit tests show branch behavior, not bug absence.
9. **Original repro now passes?** If no: **Inconclusive or wrong-surface: flag; not a pass** and stop without staging or opening a PR. If yes: **Stage commits; failing repro before fix when applicable**, so the failing repro lands before the fix in git history. This is the canonical **sequence-verifiable-units** principle skill, the failing test first and the fix on top.
10. Run **Opening a PR**.

**Reply:** what was broken, root cause, fix, how you verified. Paste failing-then-passing repro output verbatim.
