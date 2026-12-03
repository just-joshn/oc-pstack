---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

**OpenCode V2 (Conditional):** Use configured remote OpenCode worker sessions for the cloud-default path; local only when needed by the task. Create at exact pushed branch/SHA in isolated location. No native environment/cloud_base_branch subagent parameter is assumed. Preserve general role, per-worker model mapping, report schema and one retry for missing SHA/method. Any coverage gap remains nonpassing.

## Start

Open a `todowrite` list with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: done predicate; slices / race / mixed; selection rule; exact SHAs

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Pick the worker model from the `swarm workers` role in `pstack/models.json` (`pstack_models` with `read`). If `pstack/models.json` or that role is missing, `pstack_spawn` with `role: "swarm workers"` resolves the default policy target (`claude-opus-5-5-high-fast`) against the server's catalog. For `auto` or `inherit-parent`, the derived agent leaves `model` unset so the workers run on the parent model. If a selected model/variant is rejected, never retry it: pass it in `exclude` so `pstack_spawn` falls back (role → skill fallback → same family → omit model) and say so. For a model race, name each arm's `provider/model#variant` reference up front. Pick each subagent's reasoning level for the job, per the Subagents section of the **poteto-mode** skill.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: general role; remote OpenCode sessions by default; local only if needed

Spawn all N workers in one message with `pstack_spawn`, `agent: "general"`, `role: "swarm workers"` for the step 3 model, and `host: "auto"` (or a named provisioned remote host). Run a worker locally only when the task requires access to something on the user's computer; say what it needs and give writable workers isolated worktrees. If the required remote placement is unavailable, report `BLOCKED`, not a local substitute.

For each remote worker, pass the pushed branch as `ref` and the exact expected `sha`, including when the branch is the default.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

If a worker drops out, proceed with N-1 and note it.

**Read terminal PASS / ISSUES / BLOCKED results by sessionID**, using the sessionID `pstack_spawn` returned for each worker (`pstack_run` or `pstack_history`). Do not paste raw worker dumps.

**Required SHA and method recorded?** If yes, the result goes to Phase C. On the first miss of the SHAs or method its brief names, drop that result and **Respawn once** with the same brief, then read its terminal result again. On the second miss, **Record gap; not a pass.** The gap goes into Phase C as a nonpassing slice.

## Phase C: Aggregate; every required slice; declared race rule

A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of.

## Phase D: one consolidated report, issues and gaps

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
