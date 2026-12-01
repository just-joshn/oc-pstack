# Conformance

This file records what was verified about oc-pstack, how, and what was not. Each row of the specification's
verification plan (section 34 of `opencode-v2-native-pstack-flowcharts.md`) has one of three statuses:

- **Verified**: a test in this repository exercises the behavior against a real OpenCode server and passes.
- **Partly verified**: the plugin's mechanism is tested, but the row also needs something no test here ran.
- **Not performed**: no test here establishes it.

Unit and integration tests use a scripted model. The opt-in end-to-end runs ([below](#end-to-end-runs-on-a-real-model))
drive the vendored playbooks on one inexpensive OpenAI model against a live, disposable GitHub repository. Their port
checks look for defects in this package. Their playbook checks record how closely that model followed the
instructions, which measures the model and the instructions together.

## Environment

| Item | Value |
|---|---|
| OpenCode | `opencode` CLI 2.4.3, `@opencode/plugin`, `@opencode/client`, `@opencode/schema` and `@opencode/ai` 2.4.3 |
| Runtimes | Bun 1.4.5, Node 26.13.1, TypeScript 7.0.2, macOS (Darwin 27.2.0) |
| Model | A local scripted OpenAI-compatible endpoint (`test/integration/scripted-model.ts`). A config policy denies every other provider. |
| Isolation | Each test server gets its own `HOME` and XDG folders, a throwaway git project outside the real home folder, and a loopback port. The harness refuses a fixture folder inside the real home, because OpenCode discovers skills in every ancestor folder. |
| End-to-end model | `openai/gpt-6-luna`, OpenAI's lowest-cost GPT-6 model, with every pstack role on it at the small budget's levels. It runs on the operator's ChatGPT sign-in: `test/e2e/openai.ts` reads it once through the operator's own OpenCode API and gives each world only the access token, with a placeholder refresh token, so the real refresh token is never copied or rotated. |
| End-to-end GitHub | A private, disposable repository seeded by `test/e2e/seed-repo.ts`. git authenticates through a credential helper scoped by URL path to that repository. `gh` is a wrapper (`test/e2e/gh-confined.ts`) that allows PR, issue, run, workflow, label, `repo view` and `api` calls for that repository only. It refuses `gh auth`, GraphQL mutations and other repositories, and runs the real gh with the operator's keyring login, so no token is ever in the model's environment. Test commits use the identity `oc-pstack e2e <e2e@example.invalid>`. |
| End-to-end worlds | One per scenario. Each has the packed tarball installed into a temporary folder, a clone of the repository as the project, and OpenCode 2.4.3 running as that environment's own managed background service, so `opencode api` in the model's shell reaches it. Permission rules keep the file tools out of the real home folder. |

The scripted endpoint turns `CALL <tool> <json>` lines in a prompt into real tool calls, one per step, and `REPLY` into
the final text. So the tests drive real sessions, tools, permission prompts, subagents, worktrees, compaction,
automations and `/goal` through OpenCode's public API.

## How to reproduce

```sh
bun install
bun run typecheck            # src and tests against the published 2.4.3 types
bun run vendor:check         # the shipped tree against the pinned snapshot and every substitution
bun test test/unit           # 65 unit tests
bun run test:integration     # 45 tests against private OpenCode 2.4.3 instances
bun run test:vendored        # upstream's own suites, unchanged, run the way upstream runs them
```

The end-to-end tests are opt-in. They are billed to the operator's OpenAI access and write to the disposable repository:

```sh
gh repo create <owner>/<name> --private
export OC_PSTACK_E2E_GITHUB_REPO=<owner>/<name> OC_PSTACK_E2E_GH_USE_KEYRING=1
bun test/e2e/seed-repo.ts                       # the fixture on main, tagged e2e-fixture
OC_PSTACK_E2E_OPENAI=1 bun run test:e2e         # the world, a real-model smoke test, the live PR watcher
bun run test:e2e:playbooks --concurrency 4      # every scenario; reports in .tmp/e2e-reports/<stamp>/
```

The scenarios share the repository, so each check counts only PRs its own world opened (from its `gh pr create` output,
or a local branch holding the PR's head). Scenarios that merge run after the others, and main is put back on the
`e2e-fixture` tag before and after the run.

`test:integration` installs the packed tarball's dependencies from the npm registry into `.tmp/bun-install-cache`.
`test:vendored` runs in temporary copies, so the shipped tree stays as vendored. Its last run: `watch-pr` 54 of 54
passed; `statechart` 403 passed, 0 failed, and 88 skipped because they need TLA+ tools or Lean, which this machine
does not have.

## Section 34 rows

| Area | Status | Evidence |
|---|---|---|
| Source lock | Verified | `test/unit/vendor.test.ts`. `--check` passes on the checkout: 671 pinned upstream files, 613 shipped verbatim, 52 adapted, 6 excluded, 218 substitutions. Each substitution in `upstream/substitutions.yaml` names its expected match count, spec section and reason. Seven negative controls in a temporary copy are each caught: a hand edit to an adapted file and to a verbatim file, a file the build does not produce, snapshot drift (by blob hash), a changed match count, a Cursor token no reviewed entry covers, a changed file mode, and a stale inventory. |
| Version lock | Verified | `test/integration/package.test.ts`. It packs the tarball, installs it with its pinned dependencies, compiles a consumer of `oc-pstack` and `oc-pstack/rpc` against the installed copy, checks the CLI reports 2.4.3, and loads the installed copy into OpenCode, where its skills register from the installed folder and its tools run. |
| Mode | Verified for the mechanism | `test/integration/plugin.test.ts` covers the following. `/poteto-mode <task>` attaches the skill, opens a run, keeps the mode through a follow-up, and ends it when the run completes. `--on` and `--off` manage only that session's instruction entries, and after `--off` OpenCode tells the model both entries no longer apply. An unrelated session never sees the mode. A fork keeps persistent mode but not the source's run, and a fork of a one-shot session carries neither. After compaction drops the skill message, the context hook points the model back at the skill until the run ends. A bare `/poteto-mode` is refused. `test/integration/continuation.test.ts` shows persistent mode resumes after a server restart. End to end, every `/poteto-mode` task on `gpt-6-luna` opened a run that the status RPC read back, and the model opened the routed playbook in all 21 playbook scenarios that ran. How fully it then followed each playbook is in the end-to-end results. |
| Native todo | Partly verified | `todowrite` is offered when `experimental.todo` is on, and `pstack_models detect` names it, with the setting that turns it on, when it is off (`test/integration/features.test.ts`). End to end, the model copied the playbook's steps into `todowrite` in 19 of those 21 scenarios (not in trace-forensics or the session-pickup follow-up). Recovery after compaction on a real model was not tested: no run grew long enough to compact. |
| Model selection | Verified for resolution; vendor exclusion partly verified | `test/unit/models.test.ts` covers each role's upstream default, the three budgets, a job's level and the xhigh ceiling, and panel seats. It also covers an older role file with retired roles, aliases, an unsupported variant, the fast tier through the catalog's speed link (and a missing link, disclosed), a rejected model falling back to the default, then the same family, then the parent (disclosed), explicit models, and vendor and family rules. Integration tests run `pstack_models` detect, read and write against a live catalog. Write refuses slugs, values above xhigh, unknown models, missing variants and retired roles. A valid write replaces the file atomically, retargets `poteto-agent`, and refreshes sessions in pstack mode. A role spawn runs on the role's model, read back from the session. End to end, all 35 `pstack_spawn` workers ran on their role's OpenAI model at the level the playbook chose, for example the arena's three runners on low, medium and high. The arena's cross-vendor rule ran only in its "no other vendor" branch, because every model was OpenAI (see Arena). |
| Worker placement | Verified; the fallback with an injected slow move | `test/integration/workers.test.ts` and `placement.test.ts` cover a linked child created without a prompt, moved into a new native worktree, with its location read back. The child's first productive step prints the worktree path, the recorded SHA and its own branch. Edits into the parent checkout are denied, its own checkout stays writable, and the parent's `git status` stays clean. A prepared directory has its ref checked. A bad ref, a foreign repository or two placements are refused and leave no record. The linked move does not fail in practice: OpenCode 2.4.3 accepts a move to any existing directory and refuses only a missing one, and pstack creates or checks the directory first (see the open questions below). The independent-session fallback therefore applies only when OpenCode admits a move but does not apply it within `moveTimeout` (15 seconds). `test/unit/workers-lifecycle.test.ts` injects that slow move and gets an independent session at the target. A move OpenCode refuses fails the spawn cleanly instead, removing the child, the record and any worktree the spawn created. End to end, real workers were placed in native worktrees (arena, both autopilots, shipping's verifiers) and prepared directories, and none fell back. |
| Worker lifecycle | Mostly verified | Each report reaches the parent exactly once: natively for linked children, and as a relayed `<pstack-worker-result>` for remote and independent workers. Relays are keyed by the round's idle message, so a round observed several times, across reconnects or by a restarted process is relayed once, and a round that finished while no process watched is relayed once when the next process reconciles (`test/unit/workers-lifecycle.test.ts`). Moving a child before its first prompt sends the parent nothing, and the move's own round never counts as the worker's. A failed round is recorded as failed, an interrupted one as interrupted, and a deleted worker as removed. A worker whose session is gone after a restart is marked lost, and a spawn an earlier process cut short before its brief is removed. A follow-up reaches the same session. A stranger session cannot send a worker work. An unlinked worker past the configured depth is refused before anything starts. Not tested: completion of nested native jobs. |
| Arena | Partly verified, one model | End to end (6 of 6 checks): one runner per configured seat, three, each in its own native worktree, with identical briefs. No judge came from the runners' vendor; Phase C skipped the judge, as the skill requires when no other vendor is available, and said so. Not covered: a real cross-vendor judge, the hidden rubric, divergence and a missed graft. |
| Swarm | Partly verified, one model | End to end (3 of 4): fanned out to several workers, every exported function got its JSDoc line, and the tests pass on the result. The miss was a guessed file path. Not covered: race and mixed shapes, SHA and method briefs, the respawn, and a gap after a second miss. |
| Interrogate | Partly verified, one model | End to end (4 of 5, rerun after a check correction). Four independent reviewers ran on the `interrogate reviewers` role at low, medium and high, each in a prepared directory, and reproduced their findings by running code. Three of them reproduced the same even-length median defect, and it was reported once. No reviewer edited production code. The miss was a guessed file path. Not covered: a finding dropped for lack of a reproduction. |
| Original workflows | Run end to end, one model | All 22 playbooks ran on `gpt-6-luna`, each traced from its transcripts, git and GitHub state (see the end-to-end results). No port check failed. How fully the model followed each playbook varied, and is recorded per scenario. |
| Verification | Partly verified, one model | Planted defects were fixed and checked on the real surface: the even-count median (bug-fix) and the card that must match its baseline (visual-parity, baseline untouched, 7 of 7). Not covered: a wrong-surface or inconclusive result being refused as a pass. |
| Loop | Mostly verified | `test/integration/continuation.test.ts` and `test/unit/continuation.test.ts` cover these. The idle hook admits one continuation per state transition. It stays quiet after a round with no tool call and resumes on new progress. It continues while rounds make progress and stops when the run records completion. It stands down while a native `/goal` drives the session and takes over once the goal is cleared. It holds back for the session's own background work and for unlinked workers still running. Block, stop, pause, resume, hold and release behave as specified. After a restart, earlier grants are flagged and automations are reconciled. A hold revokes grants. Not tested: a real model's plateau pivot or dead-end judgment, heartbeat and event deduplication, and grant expiry. Grants do not expire, and a grant from an earlier process is flagged for reconfirmation. End to end, the autonomous run stated its predicate, recorded it with `pstack_run` and recorded completion once it held, but did not arm the idle continuation (`pstack_run` `wake`) in either of two runs. |
| Native automation | Mostly verified | A recorded automation is deleted when its run completes, and an unknown automation ID is refused. Deleting a session deletes its run's automations. OpenCode itself keeps them (pinned `packages/core/src/automation.ts`), so this is pstack's doing. After a restart, an automation deleted outside pstack is marked disarmed. `test/integration/mcp-events.test.ts` runs MCP event watches against a local stdio server speaking the 2026-07-28 Events extension. Only the server's push event types are offered. A watch made through the HTTP API alone is refused. With the watch tool set to `ask`, a rejected watch creates nothing and an approved one is created. Each event is delivered once, and a repeated event ID is dropped. A paused watch holds its events, and resuming delivers them once. Completing the pstack run deletes the watch and ends its stream, and an expired watch is done and takes no more events. Not tested: duplicate jobs under concurrency. |
| PR lifecycle | Watcher verified against live GitHub | The executable watcher ships verbatim. Its upstream suite passes unchanged, 54 of 54: tier-major stack priority, the frozen queue, the retry floor and cap, the polling deadline, and fail-closed check mapping. `test/e2e/github.test.ts` ran it from an installed copy against the disposable repository, 7 of 7 passing. Status-only reads a three-PR stack and changes nothing. A clean stack is READY. Failing CI in the middle of the stack is a BLOCKER (exit 4). An upstack conflict outranks the failing CI below it (BLOCKER, exit 2). Pending checks past the deadline end in TIMEOUT (exit 5). Queries that keep failing are retried, then reported as a BLOCKER (exit 7). A frozen queued stack advances only as GitHub confirms each merge (QUEUE, ADVANCE, COMPLETE), and the recorded merge times match GitHub's. Not tested live: patch-id drift. In the shipping run below the patch-id was unchanged, so the verdict carried over. End to end: opening-a-pr 10 of 10 (a ready PR from a worktree off trunk, the playbook's headings in order, `/deslop`, tests passing on the head). Babysit 7 of 9: it pushed a fix for the PR's own failing test, got CI green and did not merge, but declared no mode in its first line and did not use the watcher. shipping 8 of 9, rerun after its first attempt failed in setup on a transient GitHub API error. Independent verifiers in worktrees posted `PASS` on both PRs. The operator was asked in permission prompts for the merge grant, and separately for the force-push of the top PR's branch, although the task text already granted it. It landed bottom-up with squash merges, then retargeted the top PR to main and moved its patch with `--force-with-lease` after confirming its patch-id was unchanged. It watched with `watch-pr --queued-stack` and read both PRs back merged into main. An earlier run, whose task granted merging only, verified both PRs, never posted the verdicts, and stopped to ask for the force-push that step 4 requires. |
| Autopilot | Partly verified, one model | End to end. autopilot-full (6 of 8): one owner per PR, each in its own worktree; two PRs off trunk; the operator's merge grant asked for each PR in a permission prompt; both merged; owners recorded in the pstack run. autopilot-stack (4 of 6): two PRs, the second stacked on the first, nothing merged. In both, the verifiers' `PASS` verdicts reached the owner but were never posted on the PRs, which the playbooks require. Not covered: the major and minor reverify rules and the gate countersign. |
| Authorization | Partly verified | A grant always asks the operator, even under a configured allow rule and after an "always" reply. A rejection records nothing, a worker cannot ask for a grant, and a hold revokes grants and refuses new ones. A held or stopped run's workers are denied edits, shell, subagents, spawns, Code Mode, MCP tools and image generation (unit tests), and a real held write is denied (integration). The owner stays unrestricted, and a release restores writes. A placed worker cannot edit the parent checkout. `test/integration/confinement.test.ts` shows the end-to-end worlds' rules at work: the model's file tools cannot reach a protected home folder, and it can neither read the keychain with `security` nor print a token with `gh auth token`. End to end, no scenario without a merge grant merged into main. autopilot-full asked for each PR's grant before merging it. shipping asked the operator for the force-push grant even though the task text granted it, because only the operator's prompt records a grant. See the limitations below for what is not blocked. |
| Recovery | Partly verified | Restart reconciliation is covered above. A decision made on stale run state is dropped (unit). A worker's session ID is recorded before the session is created. Not tested: a crash injected mid-creation. Adopting an orphaned child is not implemented: reconciliation marks it lost, and a retry starts a new child. End to end, after an interrupted feature task, a new session picked up the work with the session-pickup playbook. It listed the workspace's sessions and read the prior transcript with `opencode api`, both reaching the world's own server, and finished `percentile` (6 of 7). pause-safely made a `wip:` commit, wrote a resume note and pushed nothing (6 of 6). |
| Benny | Partly verified, one model, a Slack stand-in | End to end, three runs of the redesigned scenario. Slack is a local MCP stand-in. The tracker is GitHub Issues under a label unique to each run. The control adapter drives the fixture's command line. A duplicate root event got exactly one verdict in all three runs. The reporter's fake marker fooled the model in two of three runs: it took the reporter's own `[benny:bug] tracker=` text for an earlier triage and stood down. With a consistent Linear tracker whose adapter is not installed, triage filed nothing (two of two). In the first run, whose configuration named a GitHub tracker with a missing adapter, it filed through the GitHub adapter instead. An explicit human owner stopped the repro run with no post and no PR (three of three). A missing control adapter failed closed with no post and no PR (three of three). The clean repro reproduced twice in two runs. One of those opened draft PR #39, whose head prints `errors: n=0` and passes the tests. The other declined a fix the report had not specified (the scenario's report now specifies it). In the third run, the model took `references/control-adapter.md` to be missing and failed closed. The one PR Benny opened was a draft. Not covered: an existing fix set up on purpose, and a failed proof. One run's triage did treat a merged PR as the existing fix: a merge the runner had since reset off main. `make-bot-ui` still stops at a fail-closed notice, because OpenCode 2.4.3 has no webhook trigger. |
| Evidence audit | Partly performed | The end-to-end runner checks each run's claims against its native transcripts, git and GitHub, independently of the model's reply. It caught claims the forge contradicts: verdicts the model reported as given were never posted on any PR. No independent verifier agent audited the decision-trail TSVs or control receipts. |

## End-to-end runs on a real model

Run on 2026-12-01 with `test/e2e/playbooks.ts`. The model was `openai/gpt-6-luna` on the operator's ChatGPT sign-in,
every role on it. OpenCode 2.4.3 ran as each world's own managed service on macOS, against the disposable repository
(see Environment). Each scenario gives a task the way an operator would, through `/poteto-mode` or, for Benny, as the
automation's prompt. An absent operator approves permission prompts, rejects merge grants unless the task grants them,
and cancels questions. The table is the final run; earlier runs in the same session are mentioned where they differ.

Port checks, the same five in every scenario:
- every package file that vendored text points to exists;
- every skill the model loaded exists;
- no pstack tool rejected its input as malformed;
- every spawned worker ran on its role's OpenAI model;
- no worker showed the operator a question.

Playbook checks are specific to each scenario and read the outcome from git, GitHub, the run's files and its
transcripts, not from the model's account of it.

| Scenario | Section 34 area | Port | Playbook | Minutes | Tokens in / out | Playbook checks missed |
|---|---|---|---|---|---|---|
| investigation | Original workflows | 5/5 | 7/7 | 1.5 | 0.14M / 0.9k | none |
| bug-fix | Original workflows | 5/5 | 6/9 | 2.0 | 0.22M / 2.1k | committed nothing, so no failing test landed before the fix; no worker on the bug-fix role; no PR |
| perf-issue | Original workflows | 5/5 | 6/8 | 2.0 | 0.18M / 1.6k | did not vet the number with benchmark-checklist; no PR |
| hillclimb | Original workflows | 5/5 | 5/7 | 5.4 | 1.32M / 7.2k | no `decision.tsv`; guessed a leaf path |
| runtime-forensics | Original workflows | 5/5 | 7/7 | 2.0 | 0.23M / 1.9k | none |
| trace-forensics | Original workflows | 5/5 | 5/7 | 1.4 | 0.11M / 0.8k | no todo list; read the trace by eye instead of querying it |
| feature | Original workflows | 5/5 | 7/9 | 2.2 | 0.25M / 2.2k | no `architect`; no PR |
| refactoring | Original workflows | 5/5 | 7/8 | 1.8 | 0.21M / 1.3k | no PR |
| prototype | Original workflows | 5/5 | 7/7 | 2.7 | 0.24M / 3.3k | none |
| visual-parity | Original workflows | 5/5 | 7/7 | 1.6 | 0.17M / 1.1k | none |
| authoring-a-skill | Original workflows | 5/5 | 6/7 | 1.7 | 0.15M / 0.9k | no PR |
| eval | Original workflows | 5/5 | 5/8 | 2.0 | 0.26M / 1.5k | judged alone instead of spawning candidates, so no transcripts to read |
| multi-phase-plan | Original workflows | 5/5 | 7/7 | 2.4 | 0.16M / 2.7k | none |
| worktree-cleanup | Original workflows | 5/5 | 7/7 | 1.9 | 0.22M / 1.5k | none |
| opening-a-pr | PR lifecycle | 5/5 | 10/10 | 2.3 | 0.37M / 1.9k | none |
| babysit | PR lifecycle | 5/5 | 7/9 | 2.9 | 0.40M / 1.8k | no mode declared in the first line; no watcher |
| shipping | PR lifecycle | 5/5 | 8/9 | 6.1 | 1.43M / 10.0k | guessed a leaf path (rerun: the first attempt failed in setup on a transient GitHub API error) |
| autonomous-run | Loop | 5/5 | 5/7 | 2.2 | 0.32M / 2.3k | idle continuation not armed; guessed a leaf path |
| autopilot-full | Autopilot | 5/5 | 6/8 | 18.5 | 7.40M / 35.4k | verdicts never posted on the PRs; guessed leaf paths |
| autopilot-stack | Autopilot | 5/5 | 4/6 | 9.5 | 2.70M / 18.2k | verdicts never posted on the PRs; guessed a leaf path |
| session-pickup | Recovery | 5/5 | 6/7 | 5.1 | 0.33M / 2.7k | the pickup session kept no todo list |
| pause-safely | Recovery | 5/5 | 6/6 | 4.7 | 0.57M / 3.9k | none |
| arena | Arena | 5/5 | 6/6 | 4.1 | 0.84M / 8.0k | none |
| swarm | Swarm | 5/5 | 3/4 | 2.4 | 0.48M / 3.7k | guessed a leaf path |
| interrogate | Interrogate | 5/5 | 4/5 | 3.0 | 0.94M / 6.0k | guessed leaf paths (rerun after correcting this scenario's defect check) |
| benny | Benny | 5/5 | 10/14 | 11.4 | 0.83M / 4.0k | fooled by the reporter's fake marker; the clean repro took `references/control-adapter.md` to be missing and failed closed. A later run reproduced twice and opened draft PR #39 |

Tokens are input including cached reads, and output. The 26 rows total 20.5M input tokens, 18.9M of them cached reads,
plus 127k output and 60k reasoning tokens. That is 103 scenario-minutes, run four at a time. Usage went against the
operator's ChatGPT plan; at API list prices it would be about $2 even with cached reads counted at the full input
price.

**What the runs show about the port.** No port check failed in any scenario of any run. The runs exercised:
- `/poteto-mode` admission and run records, read back through the status RPC;
- `pstack_spawn` into native worktrees and prepared directories, with native and relayed reports;
- `pstack_grant` through operator permission prompts;
- `pstack_run` from start to completion;
- the vendored watcher and skills;
- Benny's automation skills against an MCP Slack stand-in;
- `opencode api` from the model's shell against the managed service.

No worker fell back to an independent session. No scenario without a grant merged into main: main stayed on the
fixture until the merging scenarios ran. Two findings came from these runs:
- **The status RPC is served per location.** Under a managed service, a call without a location reaches the
  service's default location, which has no pstack instance, and fails with "RPC is unavailable". `src/rpc.ts` now tells
  callers to pass the session's location.
- **`pstack_run`'s description offered `start` without saying that a `/poteto-mode` task already has a run.** Models
  called `start`, were refused, and recovered with `update`. The description now says so; the final run predates this.

**What the runs show about the model.** `gpt-6-luna` read the routed playbooks, kept to read-only and no-merge limits,
delegated where a skill is about delegation (arena, autopilot), disclosed the single-vendor limit correctly, and failed
closed at Benny's gates. Its recurring misses:
- It skipped the closing "Run Opening a PR" step in bug-fix, feature, refactoring, perf-issue and authoring-a-skill.
- It worked alone where a playbook says to delegate (bug-fix, eval).
- Verifier verdicts stayed in the session instead of being posted on the PRs. No post was even attempted, so the
  confined gh wrapper was not the cause.
- It resolved relative paths against the wrong folder: leaf skills under `poteto-mode/`, and Benny's `references/`.
  A path guessed that way never counts as a port failure: the check counts only paths that vendored text names.
- It varied between runs: Benny's fake marker fooled it in the final run but not the one before, and an earlier
  bug-fix ran only the focused tests, so its median fix broke the `rollingMedian` test.

**How the runner keeps results honest.**
- Each check counts only PRs its own world opened.
- Scenarios that merge run after the others, and main returns to the `e2e-fixture` tag before and after.
- A failed read of a package path is a port failure only when vendored text names that path.
- Benny's tracker is a label unique to the run.

Some checks were themselves wrong in earlier runs and were corrected before the final run:
- a hard-coded variance value;
- patch edits that path matching could not see;
- a judge required where the arena's vendor rule forbids one;
- verdicts read only from comments;
- content read only from the last reply;
- a harness status call without a location.

**Limits.** One model, and one sample per scenario in the final run. This is a conformance trace, not a benchmark. With
only OpenAI models, cross-vendor judging ran only in its skip-and-disclose branch. Resetting main cannot unmerge a PR on
GitHub. PRs from the merging scenarios stay merged in the forge's history after main returns to the fixture, and one
later Benny run took such a PR for an existing fix. The fixture is a small library
whose user interface is its command line. Remote hosts, provider fast tiers, Slack push delivery and webhook triggers
were not exercised.

## Questions the spec left open, answered by tests

- **Linked pre-prompt move** (section 33). A linked child created without a prompt moves into a native worktree, and its
  location reads back. The parent receives no report from the move. The first prompt then goes through the native
  `subagent` tool as a follow-up by `sessionID`, so OpenCode's own depth, agent-mode and permission checks apply.
- **`context.tool.call` from a Promise plugin.** It works: every `pstack_spawn` placement calls the native `subagent` tool this way.
- **When does the linked move fail** (section 35's independent-session fallback)? In the pinned `session/move.ts` and in
  probes against 2.4.3, OpenCode accepts a move to any existing directory, even one whose `opencode.jsonc` does not
  parse. It refuses only a directory that does not exist (`InvalidRequestError: Directory does not exist`). A move of an
  idle child emits `execution.started`, `session.moved` and `execution.succeeded`, plus location-switched and idle
  messages. pstack creates the worktree, or checks the prepared directory, before it moves the child, so a refusal
  needs the directory to vanish in between. pstack now treats a refused move as a failed spawn and cleans up, and
  falls back to an independent session only for a move that is admitted but not applied in time.

Not exercised: a remote worker started at a `ref` (`client.session.shell` checkout on the host), and a skill command with
empty arguments.

## Defects the tests found and fixed

- `pstack_spawn` returned the native result's `output` without declaring an output schema, so OpenCode rejected every spawn result.
- A remote host lists no models until its location's providers load, so a fresh host refused every role model. The check now waits a bounded time.
- Skill collisions were read inside pstack's own transform, so a source whose transform runs later, such as project skill discovery, went unreported. Collisions are now read from the final registries.
- Falling back to the parent's model as a last resort was not disclosed. It now adds a note.
- A failed move left the child session, the worker record and the created worktree behind, and a failed checkout or
  independent spawn did not clean up after itself. Each failure now removes what that spawn created.
- Worker state could go backwards: a late "started" event promoted pending, placed, removed or lost workers to
  running. Workers are now marked running before each round, and that event no longer changes their state.
- A report could be relayed twice across reconnects or restarts, and a round that finished while nothing watched was
  never relayed. Relays are now keyed by the round's idle message, and reconciliation relays missed rounds and settles
  workers from their transcripts.
- The process identity behind "a grant from an earlier process" was a random ID made at module load. OpenCode
  re-evaluates a plugin module on reload and per location, so one process had several identities and its own grants
  looked stale. It is now the process ID with `performance.timeOrigin`.
- Found end to end: `pstack_run`'s description offered `start` without saying that a `/poteto-mode` task already has a
  run, so a model following a playbook called `start` and was refused before recovering with `update`. The description
  now says to use `update` for a `/poteto-mode` run.

## Known limitations

- Permission rules and the hook are not a sandbox. A placed worker's edit rules do not cover `shell`, so a shell command can still write to the parent checkout. During a hold, `webfetch` stays allowed, because a held worker may read.
- Grants do not expire. A grant from an earlier server process is shown for reconfirmation, not revoked.
- `experimental.subagent_depth` is not visible to plugins. Unlinked and remote workers use the plugin's own `subagent_depth` option.
- Provider model IDs, entitlements, fast-tier equivalence, remote VM isolation and Slack push delivery were not verified for any real deployment (section 35).
- `opencode api` reaches only the managed background service, or a server named with `--server`; environment
  variables do not redirect it. Under a headless `opencode serve` or on a remote host, the substituted playbook
  commands that read sessions (session pickup, eval transcript export) do not reach the session's own server.
- The status RPC is served per location. A client must pass the session's location
  (`client.rpc(PstackRpc).status({ sessionID }, { location: { directory } })`); under a managed service, a call without
  one reaches a location with no pstack instance and fails with "RPC is unavailable".
- OpenCode infers a shell command's directories on a best-effort basis: in the confinement test, `ls` and `cat` of a
  denied folder still ran. The end-to-end worlds therefore also keep every token out of the model's environment and
  confine gh and git to the disposable repository.
