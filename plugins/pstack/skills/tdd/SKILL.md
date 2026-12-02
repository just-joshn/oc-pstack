---
name: tdd
description: "Use only when the user explicitly asks for TDD, a failing test, or a regression test, OR when the bug has an obvious cheap local test target. Skip when the test path is unclear, expensive, integration-heavy, or not requested."
disable-model-invocation: true
---

# TDD Bug Fix

**OpenCode V2 (Preserved):** Keep cheap-test guard and explicit TDD request semantics; run failing-before, fix root cause, rerun, report missing evidence.

Use this skill only when the user explicitly asks for TDD, a failing test, or a regression test, or when the bug has an obvious cheap local test target. Skip it when the test path is unclear, expensive, integration-heavy, or not requested.

When fixing a bug with a clear, cheap test path, make the broken behavior executable before changing production code. The goal is a focused regression test that fails before the fix and passes after it.

Do not force a test when it would be impractical. If the available test would require broad harness setup, brittle mocks, slow end-to-end infrastructure, production-only state, vague reproduction steps, or large unrelated fixture churn, skip adding a new test and use the closest useful verification instead.

## Workflow

1. **Confirm intended behavior and cheap local test target.** Identify the intended behavior, current behavior, affected path, and smallest observable reproduction. Prefer the closest unit, component, integration, or regression test already used for that codepath. If no cheap local test target is obvious and the user did not explicitly ask for TDD, stop here and use the closest useful verification instead. Do not create a test path from scratch just to satisfy the workflow.
2. **Write smallest focused failing test.** Add the smallest focused test that would have caught the bug. The test should encode intended behavior, not mirror the current implementation.
3. **Run before fix; correct unrelated failure or passing repro.** Confirm it fails for the intended reason. If it passes or fails for an unrelated reason, correct the test or reproduction before editing the implementation.
4. **Fix smallest root cause.** Make the smallest production change at the root cause that satisfies the intended behavior while preserving nearby contracts. Do not patch the symptom.
5. **Rerun regression and nearby validation; report before/after.** Confirm the test now passes and nearby checks still pass.

## If a Failing Test Is Impractical

Use the closest executable regression check instead: a targeted script, manual reproduction command, browser automation, snapshot comparison, log assertion, or focused integration check.

Prefer no new test over a bad test. A bad test is one that mostly tests mocks, encodes current implementation details, depends on timing or unrelated global state, needs expensive infrastructure for a small fix, or would be deleted immediately after proving the fix.

## Guardrails

- Do not change tests merely to match a wrong implementation.
- Do not weaken existing assertions unless the expected behavior has genuinely changed and the reason is clear.
- Keep the regression test focused on the bug. Avoid broad fixture churn or unrelated coverage expansion.
- If the bug is flaky, make the test deterministic where possible and document the signal being locked down.
- If the bug exposes a broader class of failures, first land the focused regression path, then consider additional sibling coverage.

## Final Response

Report the evidence, not just the outcome:

- Name the failing-before test or executable check and the failure it produced.
- Name the passing-after test run and any nearby validation performed.
- If failing-before evidence could not be demonstrated, state why and describe the closest regression check used instead.
