### Multi-phase or multi-PR plan

**You own the plan, not the code. The plan is a checklist an owner runs box by box and the operator audits from the evidence.** The plan is the deliverable. Do not implement.

**OpenCode V2 (Preserved):** Plan is not permission to execute. Keep separate explicit operator go and unit/live/perf gates; interaction changes await operator review.

1. **One or two files with obvious approach?** If yes: **Skip plan; say so and stop.** If no, plan.
2. **Settle empirical questions by prototype** before you write, per `playbooks/prototype.md`. Ask the operator only about a product or preference call that no run can settle.
3. **Write plan file: PR landing order, dependency graph, files and evidence.** Open with what changes, the PR ids in landing order, and the dependency graph, which says which PRs are independent and branch from trunk, which wait for which, and the files each may touch. Then one section per PR. One PR is one change with its own evidence (the **sequence-verifiable-units** principle skill). Each section has checkboxes for what it depends on, the files it edits, the one change it builds, the result you see, and its verification.
4. **Unit, live and perf boxes; interaction changes wait for operator review.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Each live box drives the real surface with a concrete scenario and a pass predicate. The perf box names the metric, the probe, the trunk baseline measured first, and the number that fails. A PR that changes an interaction waits for the operator's review before merge.
5. **Hand back plan path and stop.** Execution needs a separate explicit go. **Execution starts on operator’s explicit go.**

**Reply:** the plan path, the PR ids with their dependencies and the review-gated set, and what stays unproven.
