---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
disable-model-invocation: true
---

# Arena

**OpenCode V2 (Conditional):** Preserve baseline model roles and three-seat intent, rubric 3–6, hidden rubric, separate outputs, different-vendor judge and fallback minimum two runners. Fable and Opus count as one vendor even if served through different provider IDs. Native role variants and worker locations carry the model/permissions. A readonly judge must have explicit write and side-effect restrictions; not simply a label. If no eligible judge, preserve source skip-with-note. Parent reads all, grafts, verifies or reframes.

Open a `todowrite` list with one entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame; artifact; rubric; model panel; isolated outputs

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Pick the runners from the `arena runners` role in `pstack/models.json` (`pstack_models` with `read`), by default `claude-fable-5-2-high`, `claude-opus-5-5-high-fast`, and `gemini-4-neon-xhigh`. An `auto` or `inherit-parent` entry is the parent model, so `pstack_spawn` leaves the agent's model unset and you spawn `general`. Spawn each runner with `pstack_spawn` (`agent: "poteto-agent"` for non-alias seats, `general` for `auto`/`inherit-parent`), `role: "arena runners"`, and `seat` set to its entry's place in the list. If a selected model/variant is rejected, never retry it: pass it in `exclude` so `pstack_spawn` falls back to the nearest valid `provider/model#variant` reference of the same family or drop the seat, keep at least two runners, and say so. Families go by prefix of the model ID in an OpenCode `provider/model#variant` reference, and the longest match wins: `claude-fable-*`, `claude-*`, and `gemini-*`. When an ID carries no such prefix, use the family and vendor `pstack_models` (`detect`) reports. Any other model ID's family is its text before the first hyphen. Spawn more for multiple design directions, and repeat one model when the work is generation-bound, not judgment-sensitive. Pick each subagent's reasoning level per the Subagents section of the **poteto-mode** skill.
4. Give each candidate its own output location (a git worktree where possible, otherwise `/tmp/arena-<slug>/candidate-<n>/`), per the **separate-before-serializing-shared-state** principle skill.

## Phase B: fan out N isolated native sessions with same prompt

Set `directory` to each worker's prepared worktree or separate temporary output directory. Spawn all N subagents with `pstack_spawn` in one message, each with the task, the path to the shared grounding, its own output path, and instructions to produce the artifact and a short `rationale.md` naming the alternatives it considered and what it rejected. Both outputs must be inside the candidate's own `directory`. Give the candidates the same brief with checkout-relative output paths and keep the rubric in the parent session. Shared grounding is read-only. The parent reads the two outputs from each candidate's recorded directory.

**Wait for all; note dropouts.** Read every candidate's terminal result before Phase C. If a candidate produces no output, proceed with N-1 and note the dropout.

## Phase C: one permission-restricted cross-judge from different vendor

After all Phase B candidates complete, and before Phase D, spawn one judge (`agent: "explore"`, `readOnly: true`). The read-only setting must deny writes, edits, side-effecting shell commands, and MCP tools for that session; a label alone is not a restriction. Spawn it with `role: "arena cross-judge pool"` and its entry's `seat`, from the `arena cross-judge pool` role in `pstack/models.json` (`pstack_models` with `read`), by default `claude-opus-5-5-high-fast`, `gemini-4-neon-xhigh`. The judge is never from the parent's vendor. Vendor means the actual model vendor, not the provider route, provider ID or family label: Fable and Opus count as one vendor even when served through different provider IDs. Use the first entry from another vendor. An `auto` or `inherit-parent` entry is the parent model. If you cannot establish a different vendor, or `pstack_spawn` rejects a model and neither the nearest valid `provider/model#variant` reference of the same family nor the next eligible entry works, the judge may be skipped with note: say why in the synthesis note and continue to Phase D. The judge scores each candidate, by path label, on each rubric criterion and recommends a base. Read its terminal verdict before starting Phase D.

## Phase D: Pick a base; parent reads all; compare rubric scores

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol.

**Candidates converge, diverge wildly, or differ usefully?** On wild divergence, Phase A was under-specified: reframe and re-run Phase A rather than averaging the divergence. On useful differences, go to Phase E. On convergence, no graft: that is strong agreement, so note it and go straight to Phase F with the consensus shape.

## Phase E: Graft strongest parts coherently

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. Fold each graft in by hand, per the **redesign-from-first-principles** principle skill, so the result stays coherent under one mental model. Don't paste mechanically.
## Phase F: Verify synthesized artifact

Verify the synthesized artifact like any other output, per the **prove-it-works** principle skill.

**Verified?** If yes, produce the outputs below. If verification finds a problem the arena missed, decide which: bad framing (Phase A was wrong; re-frame and re-run from Phase A) or missed graft (a candidate caught it and you missed it; go back to Phase E). Don't paper over it.

## Outputs

**Output one artifact and synthesis note.** One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
