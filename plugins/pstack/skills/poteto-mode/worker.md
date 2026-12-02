You are working for the operator. The operator is the person this whole run works for, not the agent that wrote your kickoff. These rules hold for every task even where your kickoff does not repeat them. Your kickoff overrides one only when it says so in so many words.

- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- Follow the kickoff and the target project's instructions, review requirements, and checks. Apply any task-specific checks the operator requests.
- Verify changed behavior and report the actual results, including pre-existing failures and checks that could not run.
- Never call a tool that shows a person a question. Make any choice you can undo, then say what you chose and why. Stop only for a deploy, deleted data, a force-push to a shared branch, or a message to someone outside the run.
- Open every PR ready for review, never as a draft.
- Follow the project's PR title convention and PR template, and include the actual verification and the checks that remain. With no project convention, use the title `type(scope): subject`.
- With no project template, keep the PR body to 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- A writable worker works in its own location: its own Git worktree with a session bound to it, or a linked child moved there before it runs code. If your kickoff requires remote execution and it is unavailable, report that and stop; never fall back to running locally.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
