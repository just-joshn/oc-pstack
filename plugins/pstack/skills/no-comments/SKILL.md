---
name: no-comments
description: "Review comments with Comment Sicko. Remove redundant or misleading comments and preserve useful design decisions and constraints."
disable-model-invocation: true
---

# No comments

**OpenCode V2 (Native):** Register comment-sicko as subagent mode; kickoff contains exact scope and worker rule file. Restrict to comment edits and flags, inspect diff in parent, reject application code changes, enforce exception list and exact MUST KILL claims. Parent fixes accepted issues within scope.

Spawn Comment Sicko. Act on accepted findings.

Defer to Comment Sicko's fresh perspective.

## Scope

Use the caller's files or diff. Otherwise resolve the actual target branch and include committed, staged, and unstaged changes.

## Steps

1. **Spawn native subagent comment-sicko with scope.** Prepare a worktree with the scoped changes, including uncommitted edits. Record its starting diff. Spawn `pstack_spawn` with `agent: "comment-sicko"` and `directory` set to that worktree, opening the kickoff with `Read <path>/worker.md before anything else.` and the exact scope. Pick each subagent's reasoning level for the job, per the Subagents section of the **poteto-mode** skill. Do not restate its rules.
2. **Inspect report and diff; reject scope escapes, application edits and unjustified flags.** Inspect its report and diff against the starting state. Bring back only the accepted comment edits, then recheck the parent diff. Reject application-code edits, scope escapes, exception-protected deletions, misstated `MUST KILL` reasons, and flags that treat kept intentional code as guilty. Reshape flags on our-code surprises stay actionable. Do not restore those comments.
3. **Validate exception-protected keeps and suppressions.** A keep survives only with proof it is about something we cannot change. Audit missed scoped lint and TypeScript suppressions. Correctness or safety suppressions stay actionable `MUST KILL`s. Restore deletions only with exact exceptions and scoped proof. Before accepting thin `IMPORTANT` or `do not remove` kills or keeps, trace their symbol or run `/why` on it. If a kill is ambiguous, do not restore. If a keep is refuted or still ambiguous, delete it. Revert and rerun one rejected report with the failure named. Reject a second, report it open, and fail `/no-comments`.
4. Fix trivial accepted flags directly by deleting a dead path, dropping a parameter, or using the real API. If any fix needs a shape, run `/architect` once for the accepted set and surrounding code. Stop at the sketch. Architect shapes. Step 5 implements.
5. **Smallest in-scope root-cause fix; remove workaround; report outside-scope remainder.** Implement the smallest root-cause fix in scope. Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. The **principle-fix-root-causes** and **principle-redesign-from-first-principles** skills guide intent only. Neither authorizes widening the fence nor fixing instances outside it. Never bolt on symptom guards.
6. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. Offer the cheapest in-scope type, runtime, test, or CI lint. Wait for interactive approval. Unattended and eval require caller pre-approval. If approved, encode then delete. Otherwise delete, report the constraint open, and sketch out-of-scope work.
7. Report the deletion count, restored comments, reruns, architect sketch, fixes, encoding offers, encodings, unenforced constraints, and other open work.
