### Pause safely

**You own a clean stop. Leave a checkpoint a cold-start agent can resume from.** This is explicit only. On "keep going", "going to bed, keep going", or "don't stop", do not pause.

**OpenCode V2 (Native):** Mark hold, stop native automation wakeups, interrupt delegated sessions with resume false at a safe boundary; do not delete session histories. Preserve WIP commit and off-context note. No new PR or push unless already out, as baseline prescribes.

1. **Finish or back out atomic step; interrupt nested sessions; stop automation ticks.** Stop at a safe boundary and start nothing new. At that boundary, use `pstack_run` with `hold` to interrupt the run's workers and disarm its wakes without deleting session histories.
2. **Take no irreversible action; no new PR or push** unless you already had one out.
3. **Commit uncommitted edits as clear wip: commit** on the current branch, one commit with a `wip:` subject, so nothing is lost. If the tree is broken, say so in the commit body in one line.
4. **Write off-context resume note; link existing decision trail if any.** Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, and gotchas. For the compaction trigger write it to a file like `/tmp/<slug>-resume.md`. If a show-me-your-work trail exists, point at it instead of duplicating it.

**Reply:** where you are in the loop, what's on disk versus still in your head (paths, no diff dumps), the commits you made and whether the tree is clean, and the first action on resume. This is a pause, not a final report.
