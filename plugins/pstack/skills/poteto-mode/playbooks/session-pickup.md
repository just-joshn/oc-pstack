### Session pickup

**You own the resume point. Read the prior trail, don't redo it.**

**OpenCode V2 (Native):** Use project/directory-scoped session list/context, explicitly known remote server/sessionID or branch and durable decision record. Do not scan unrelated projects. Prior trail authoritative input, not proof; do not redo completed work.

1. **Locate scoped prior session context, remote server/sessionID or branch.** A native OpenCode session in this workspace (`pstack_history` with `list` for this exact directory, then `context` for its ID), its pstack run record (`pstack_run` with `status`), a known remote worker (`pstack_history` with `context` and its recorded session ID), or a pushed branch. Do not read unrelated projects or directories. Read the metadata overview and last messages first, then scan back for the decision points. Parse a long transcript in a subagent and keep the reduced timeline in the main thread (the **principle-guard-the-context-window** skill). Pick each subagent's reasoning level for the job, per the Subagents section.
2. **Reconstruct operational state: branch, worktree, landed work, todos, decisions.** What already landed (`git log`, `git diff` against the base), the open todos, the pending workers and automations (`pstack_run` with `status`, Code Mode `tools.automation.list`), the decisions made. The prior trail is authoritative input. Resist the bias to re-derive it.
3. **Diff done vs pending; name resume point; do not redo completed work.** Compare what shipped against what was planned. Do not re-run the prior repro. A "let me verify from scratch" pass means you're treating the trail as untrustworthy when it's authoritative.
4. **Route remaining work to matching playbook; pickup ends here.** Pick the verdict: continue the execution, ship a finished recommendation, ratify or override a prior conclusion, or postmortem a failed run. The routed playbook owns the rest.
5. **Verify inherited claims against original goal on real artifact** (the **principle-prove-it-works** skill). The trail is input, not proof; a passing prior self-report is not the proof.

**Reply:** where the prior agent stopped, what you inherited vs redid (ideally nothing redone), the resume point, and the outcome.
