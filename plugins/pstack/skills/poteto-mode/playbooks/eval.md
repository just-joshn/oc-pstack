### Eval

**You own the experiment design. Plan, blind, run, synthesize.**

**OpenCode V2 (Conditional):** Use ctx.session.context and project/directory-filtered session.list, or scoped session logs via the V2 API. Collect actual tool reads and outputs; compare candidate artifacts with judge rubric. Never scan unrelated sessions or use self-report as proof. Keep exact sanitized directories and no rubric leakage.

**Non-negotiables for blinding:**

- No `eval`, `test`, `judge`, `experiment`, `rubric`, `score`, `compare`, `benchmark`, `candidate`, or `arena` in any directory, file, or prompt the candidate sees.
- The candidate prompt looks like an organic user request. State the goal, not the meta.
- No chain-eliciting cues. Don't ask the candidate to list which skills, principles, or files they applied. Ask for design notes generally and grade chain-following from code shape, not self-report.
- Sanitize directory and slug names. Use project-shaped names a user might pick.
- Don't tell the candidate other candidates exist.
- The judge can know it's judging but sees outputs by sanitized label only, never by model name.
- Comparing two variants: one judge scores both sets in a single pass on one scale, blind to which set each came from.

**Steps:**

1. **Frame variant and behavior; judge-only rubric (3–6 criteria).** State what variant is under test and what behavior counts as success. Write the rubric for the judge only. Hold it back from candidates.
2. **Set up sanitized per-candidate working directories** with the variant in place. Plant any context an organic task would have: a project skeleton, the skills the candidate would naturally read.
3. **Author one organic prompt; no measurement leakage.** What a user would type.
4. **Spawn N parallel candidates via arena Phase B** (the **arena** skill), on different models. Each works in its own sanitized dir. Same prompt to each. Pick each subagent's reasoning level for the job, per the Subagents section. An agent that only dispatches, polls, or packs results uses `pstack_spawn` with `role: "swarm workers"` and `effort: "medium"`.
5. **Spawn one blinded different-family judge via arena Phase C.** The judge sees outputs by sanitized label and the rubric, never a model name.
6. **Verify chain from scoped OpenCode session context and tool records, not self-report.** Read each candidate's native session with `pstack_history` (`context` with the recorded candidate session ID). To locate eval sessions, use `pstack_history` `list` filtered to this project and directory. Never scan unrelated sessions or use self-report as proof; reading sessions outside this eval crosses workspace boundaries and reads private chats from unrelated projects. Look at which files each candidate actually opened. Grade chain-following from the files it really read plus the shape of the code, never from the candidate's own claims.
7. **Read every candidate output; compare judge verdict; synthesize.** Read each end to end yourself. Disagreement means a model is biased or the rubric is ambiguous.

**Reply:** variant under test, rubric, per-candidate notes, judge's verdict, your synthesis, and a recommendation for whether to promote the variant.
