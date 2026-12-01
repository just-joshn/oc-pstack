# Conformance

## Audit against the attached OpenCode 2.4.3 design

The 1,293-line repository-root `opencode-v2-native-pstack-flowcharts.md` is the reference for this audit. It
contains 42 charts, 361 nodes and 366 transitions. Its charts condense the pinned workflows; they specify the
behavior and the OpenCode adaptations. The byte-level comparison uses the upstream Git tree at
`43fc4fd50d73f4f32cca95cf8563a4c7b24b80c9`. The earlier implementation used a different draft of the design.

- **Source:** All 671 pinned paths, blob hashes and file modes matched the upstream tree. `bun run vendor:check`
  verifies 611 verbatim files, 54 adapted files, six exclusions and 238 exact-match substitutions. All 87 distinct
  upstream paths linked by the design have shipped destinations; all 321 relative Markdown links checked resolve.
  The package retains the two MIT notices, all 22 playbooks, all 24 principle leaves, all 18 Team Kit skills and
  both Team Kit agents. The two Team Kit `.mdc` rules are excluded. The three port-owned files are the authoring
  skill and its validator, and Benny's marker validator.
- **Runtime:** Typechecking, all 67 unit tests and all 56 integration tests passed. The integration tests exercise
  the local checkout and installed tarball against OpenCode 2.4.3 with scripted model responses, real OpenCode APIs
  and isolated `HOME`, XDG directories, checkout paths and loopback endpoints. The vendored
  suites ran unchanged: `watch-pr` passed 54 tests; `statechart` passed 403 and skipped 88 that require TLA+ or Lean.
- **Live forge:** All seven live GitHub watcher tests passed on the disposable repository. The queued-stack case
  merged into a temporary base branch and checked GitHub's merge timestamps. Cleanup left no open PRs and `main`
  at fixture SHA `79ac583a724cbb19e1974cb2034060610e615efe`.
- **Real model:** The current staged sweep used anonymous DeepSeek V4.1 Flash Free on OpenCode 2.4.3. Bug fix,
  Arena, remote Swarm, and Autopilot-stack passed their scenario checks. The provider's free quota stopped the
  sweep. The results and paid-account blockers are below. The earlier OpenAI runs are retained as historical evidence.

### Native interface contract

| Design area | Implementation and evidence |
|---|---|
| Package and install | `oc-pstack` is the package and plugin ID. The tarball installs and loads with the pinned 2.4.3 dependencies; `test/integration/package.test.ts` checks package exports, notices and real registered paths. The design's `opencode-pstack` name and `index.ts` root layout were proposals. |
| Catalog and invocation | `src/resources.ts` registers the shipped paths and preserves the upstream auto-invocation flags. Slash commands and explicit skill attachments enter the same session. `src/mode.ts` uses keyed instructions for opt-in, compaction and fork behavior. `plugin.test.ts` checks visible and hidden skills, same-session admission and collisions. |
| Todos | `/setup-pstack` and the todo-dependent workflow commands fail before admission if `todowrite` is unavailable; `pstack_models write` checks again. `features.test.ts` covers the disabled case. The prompts require copying the steps first; setup cannot force a model to follow them. |
| Model configuration | `pstack/models.json` is revision 3; reads legacy Markdown only if JSON is absent. Setup retains aliases, migrates recognized defaults and confirms the complete table. Unit and integration tests cover atomic replacement, variants, the effort ceiling, fast-tier disclosure, reloading hidden seat profiles and the model on a native worker. The live 2.4.3 catalog and loopback transport exposed the Claude Fast representation; paid account access is separate. An alias whose parent exceeds `xhigh` is rejected rather than silently changed. |
| Delegation | `src/workers.ts` uses native background subagents for linked children and native session prompts for independent workers. It checks permissions and depth, puts the absolute `Read …/worker.md before anything else.` line first, preserves the session on follow-up, and records the effective model. `workers.test.ts`, `placement.test.ts` and `workers-lifecycle.test.ts` cover these paths. |
| Local and remote placement | Writable workers get an independent checkout and branch by default. Remote placement checks the pushed ref, full SHA, origin, host OpenCode version, plugin revision and model catalog before the productive prompt. Two private 2.4.3 servers verified it, including nested worker records, receipts, result relay and hold. Required remote placement returns `BLOCKED` without a local substitute. |
| Isolation and approvals | Native approvals and denies remain in force, with session rules inherited by workers. `authorization.ts` blocks questions, restricts judges to read tools, fences edits and explicit shell starting directories to the worker checkout, and blocks worker writes on hold or stop. Native permission prompts back grants and hold release. The process and credential boundaries still depend on provisioning. |
| Wake and stop | `pstack_run schedule` uses native timer or authorized MCP event-watch admission. `continuation.test.ts` and `mcp-events.test.ts` exercise delivery to the run owner, duplicate registration, stop cleanup, restart reconciliation and event ID deduplication. A queued tick whose run is no longer active loses its tools. Native event watches still require a connected MCP server with push support. |
| History and evidence | `pstack_history` reads native transcripts and lists with project and directory checks, with a separate route for recorded workers. It refreshes native worktree inventory; `worktree-audit.sh` consumes that scoped data. `pstack_run status` reads worker trees and receipts; the forge and decision trail remain the evidence of actual changes. |
| Proof and cleanup | Bundled `control-ui`, `control-cli`, `deslop`, `tdd`, `no-comments` and `benchmark-checklist` retain their source gates. The installed `create-skill` validator checks metadata, local paths and cross-skill links. Browser/CDP or PTY access is supplied by the target project. |
| Forge and watcher | The `watch-pr` launcher, Bun sources, manifest and lockfile match upstream. The upstream suite and disposable-repository tests distinguish `STATUS`, `READY`, `COMPLETE`, `BLOCKER`, retry and timeout. Origin behavior is traced to the playbooks; the live forge test used GitHub. |
| Benny | The pack is dormant and its operational Markdown does not register as skills. Setup requires a fresh project-scoped verification, committed configuration, operator authorization and supported delivery. The packed marker checker rejected spoofed authors, wrong threads and conflicting markers. Actual Slack, tracker, control adapter and process credentials remain deployment prerequisites. |

### Coverage of the 42 charts

Each row identifies where the chart's transitions are carried in the package and the evidence relevant to this audit.
For model-directed instructions, a source trace establishes what the plugin tells the model; it does not establish
that every model will take the prescribed branch. The earlier real-model results are linked below.

| Chart | Source or runtime evidence |
|---|---|
| Entry, routing and ownership | `poteto-mode/SKILL.md`, `src/mode.ts`: same-session command, goal and smallest change, owner-scoped run, keyed persistent opt-in, todo requirement, `figure-it-out` fallback and unslop report. |
| Routing: investigation, diagnosis and design | `poteto-mode/SKILL.md` retains all 10 labels in this group and their playbook files. |
| Routing: authoring, evaluation and delivery | Same index, seven labels and their files. No new selection priority. |
| Routing: sessions and unattended work | Same index, five labels and their files. |
| Conditional non-negotiables | `poteto-mode/SKILL.md`: independent triggers; all 24 leaves are shipped and each applicable leaf must be read before use. |
| Model setup and role resolution | `setup-pstack`, `models.ts`, `models.test.ts` and `tools.test.ts`: migration, budget/effort, complete mapping, confirmation instructions, reload and optional verification-skill offers. |
| Delegation lifecycle | `workers.ts` and worker tests: routed agent IDs, hidden seats, model fallback, first-line kickoff, verified placement before production work, fresh-by-default direction and same-ID follow-up. |
| 01 Investigation | `investigation.md` keeps read-only trace, motivation, throughput checkpoint and unslopped report. The revised smoke test observed a real model read the source in a private 2.4.3 session before answering. |
| 02 Bug fix | `bug-fix.md` keeps matching-surface repro and recheck, cause proof, red-before-green commit ordering, role and PR. On the live fixture, the agent showed the failing test, corrected median, retested and opened the verified PR. Persistent diagnosis uses a run-bound wake. |
| 03 Perf issue | `perf-issue.md` retains before/after artifact comparison, ordered hypotheses, `perf-issue` model and benchmark evidence before PR. |
| 04 Hillclimb | `hillclimb.md` retains the reproducing workload, frozen harness, `decision.tsv`, one hypothesis per round, keep/revert and no relaxed predicate. |
| 05 Runtime forensics | `runtime-forensics.md` retains real control surface, artifact reduction, live proof, source attribution and read-only outcome. |
| 06 Trace forensics | `trace-forensics.md` retains isolated bulk parsing, queryable trace, source citation and no unsolicited fix. |
| 07 Feature | `feature.md` retains the throughput checkpoint, one code owner, mandatory arena when shapes compete, no-spawn exception, real proof and PR gates. |
| 08 Refactoring | `refactoring.md` retains behavior pinning, subtraction, all-caller migration, equivalence and reader-load gates. |
| 09 Prototype | `prototype.md` retains the decision fork, throwaway artifact, same-surface comparison and handoff. |
| 10 Visual parity | `visual-parity.md` retains valid baseline and zero-diff gates, one component owner, scoped timer and disarm. No baseline or harness changes authorize a pass. |
| 11 Authoring a skill | `authoring-a-skill.md`, `skills/create-skill/`: package test exercises structural metadata, local reference files and cross-skill links using the installed copy. |
| 12 Eval | `eval.md`, `pstack_history`: sanitized candidates, private rubric, separate judge, actual transcript/tool evidence and parent comparison. No new real-model blinding trial. |
| 13 Babysit | `babysit.md` retains check/drive/threads-only behavior, forge resolution, no merge/rebase/retarget/force-push, push-before-reply and CI attribution. Watcher tested on GitHub. |
| 14 Shipping | `shipping.md` retains independent remote proof per PR, contiguous ceiling, patch-id recheck, bottom-up forge readback, frozen queued watch and next-PR-only move. Runtime placement and watcher verified separately; no new complete model-led landing. |
| 15 Autonomous run | `autonomous-run.md`: durable predicate, watcher with heartbeat, scheduled iterations, commit/discard and decision trail. Native timer, event delivery and cleanup tested; model plateau judgment is not established. |
| 16 Autopilot-full | `autopilot-full.md`: remote PR owners, queue grant, code-ready SHA, verifier lanes, countersign, CI on the current head, lease/third-rebase hold and hourly audit. The two-server worker test covers nested inventory and stop, not a full landing. |
| 17 Autopilot-stack | `autopilot-stack.md` keeps the dependent-only stack and rebase order, current-green CI, retained unchanged-patch verdict and no merge/push after handoff. The live run opened two stacked fixture PRs, recorded independent remote verifiers at both exact heads, posted both verdicts, and left the PRs unmerged. |
| 18 Session pickup | `session-pickup.md` and `history.ts`: scoped transcripts, known remote workers, actual branch/trail and proof of inherited claims. Integration tests refuse unrelated projects. |
| 19 Pause safely | `pause-safely.md`: safe boundary, native hold, no irreversible work, WIP commit and off-context note. Hold and interruption tested without deleting history. |
| 20 Multi-phase plan | `multi-phase-plan.md` retains skip for simple work, prototype check, PR/dependency/test plan and separate operator go. |
| 21 Worktree cleanup | `worktree-cleanup.md`, `worktree-audit.sh`: reconciled Git/OpenCode inventory and recent sessions, pinned and active protection, clean/merged/unused gate, branch survival and simulator/cache audit. |
| 22 Opening a PR | `opening-a-pr.md` retains isolated branch off trunk, small commits, `deslop`, title/body format, ready-for-review and no automatic babysit. |
| `figure-it-out` | `figure-it-out/SKILL.md`: native todos and five original phases, falsifiable predicate, baseline, experiment log, verification and handback. |
| `architect` | `architect/SKILL.md`: two shapes, state ownership, one path per task and limited caller knowledge; arena for large or contested design. |
| `arena` | `arena/SKILL.md`, worker tests: ordered seats, identical brief contract, private rubric, isolated outputs, different-vendor read-only judge, skip with note, synthesis and verification. The live rerun used three isolated seats with identical briefs and separate rationales and disclosed the same-vendor judge skip. The positive cross-vendor gate is covered by scripted integration. |
| `swarm` | `swarm/SKILL.md`: remote by default, exact pushed ref/SHA, declared selection rule, `PASS`/`ISSUES`/`BLOCKED`, one retry and nonpassing gaps. The revised live run used four remote workers at the fixture SHA and verified the combined result. Runtime exact-SHA refusal is covered separately. |
| `interrogate` | `interrogate/SKILL.md`: isolated copies of uncommitted changes, general reviewers, only the prescribed arena phases, rerun and dedupe, no fix. |
| `tdd` | `tdd/SKILL.md`: cheap local guard, focused failing-before test, root cause, rerun and proof. |
| `no-comments` | `no-comments/SKILL.md`, `agents/comment-sicko.md`: independent checkout carries the scoped working diff; parent imports only approved comment edits and handles exception rules. |
| Bundled `control-ui` | Original instructions and resources retained for project harness, CDP and actual app evidence. Native browser availability varies by client. |
| Bundled `control-cli` | Original terminal/PTY workflow and transcript/cleanup requirements retained. |
| Bundled `deslop` | Original diff scope and cleanup criteria retained and available as `/deslop`. |
| Executable `watch-pr` entry and policy | Pinned entry/bootstrap/schema and parser tests; tarball bootstrap and flags tested, with the same shipped watcher tested against GitHub. |
| Executable watcher terminal/polling results | Upstream policy tests and live checks: exact exits, severity priority, retries, pending timeout and frozen queue semantics. |
| Dormant Benny pack | Committed direct-file workflow, setup and test-channel gates, immutable coordinates, trusted marker, ownership/existing-fix routing, twice-repro proof and draft-only outcome. Packaged validator and generic MCP event delivery are tested; the full revised flow was not deployed to Slack. |

### MVP live verification: December 1, 2026

Two batches used the packed checkout on private OpenCode 2.4.3 servers, with isolated homes and a disposable GitHub
repository. `opencode/deepseek-v4.1-flash-free` was enabled without an account; the runners checked its zero-cost
catalog entry and a real reply before opening any fixture PR. It gave live workflow evidence with one model vendor.
Reports and transcripts are local under `.tmp/e2e-reports/2026-12-01T22-06-49/` and
`.tmp/e2e-reports/2026-12-01T22-12-01/`. Test cleanup closed four fixture PRs (`#47`–`#50`) and removed their test
branches and the Swarm branches. The disposable `main` stayed at `79ac583a724cbb19e1974cb2034060610e615efe`.

| Result | MVP scenarios |
|---|---|
| All scenario checks passed (4) | Bug fix (18/18), Arena rerun (13/13), Autopilot-stack (12/12), remote Swarm (10/10). A later Bug fix turn hit the quota after the workflow evidence and PR were recorded. |
| Partial (4) | Investigation answered correctly but skipped the todo; Hillclimb met the performance target but skipped the todo; Autonomous run met its predicate but did not arm the wake; Worktree cleanup preserved WIP, then a dismissed operator form ended the turn before the second disk snapshot. |
| Provider quota interrupted (15) | Authoring a skill, Babysit, Eval, Feature, Interrogate, Multi-phase plan, Opening a PR, Pause safely, Perf issue, Prototype, Refactoring, Runtime forensics, Session pickup, Trace forensics, and Visual parity. The terminal provider error was HTTP 429 (`provider.free-limit`). |
| Not started (2) | Shipping and Autopilot-full. The next provider preflight also returned the free quota error. |

The first Arena attempt exposed a shared scratch path for rationales that violated the checkout write boundary;
the rerun verified the corrected instructions. The todo instructions now emphasize read-only work, Autonomous run
updates the run before scheduling, and the cleanup fixture explicitly keeps tracked WIP and leaves host simulators
and caches alone. Those prompt changes need fresh live checks. The runner now stops opening new cases when the
provider reaches its quota and reports unfinished admission separately from workflow checks.

#### Provider catalog and account access

`bun run test:e2e:providers --catalog-only` found all five references below in the actual 2.4.3 catalog. The
command force-enables the public definitions for discovery only and sends no generation request. Without that
setting or credentials, Anthropic and Google exposed no callable chat models in the private test locations.

| Direct provider reference | Catalog | Live account or tier |
|---|---|---|
| `anthropic/claude-fable-5-2#high` | Listed | Test credential missing |
| `anthropic/claude-opus-5-5#xhigh` | Listed as standard-speed fallback | Test credential missing |
| `anthropic/claude-opus-5-5-fast#high`, `#xhigh` | Both listed | Test credential missing; no provider-reported `usage.speed: "fast"` |
| `google/gemini-4-neon#xhigh` | Listed | Test credential missing |

For the direct Claude route, OpenCode exposes Fast as a separate catalog ID with the same underlying API `modelID`
and a `speed: "fast"` body override, without `experimental.speed` on the entry observed here. The regression test
checks that a name alone does not count. A loopback transport test checks what OpenCode sends and confirms that a
200 response reporting `"standard"` is distinct from running at fast speed. A separate loopback probe confirmed
that the Gemini adapter sent `gemini-4-neon` with `xhigh` thinking. See [Claude Fast mode](https://platform.claude.com/docs/en/build-with-claude/fast-mode)
and [Gemini 4 Neon](https://ai.google.dev/gemini-api/docs/models/gemini-4-neon) for tier and effort availability.

To run the remaining account checks, supply `ANTHROPIC_API_KEY` and `GEMINI_API_KEY` (or
`GOOGLE_GENERATIVE_AI_API_KEY`) to `bun run test:e2e:providers`. It checks a short response at each exact effort and
requires provider-reported speed for both Fast variants. The playbook runner takes `OPENAI_API_KEY` or an access-only
`OC_PSTACK_E2E_OPENAI_ACCESS_FILE` (`methodID`, `access`, `expires`, optional `metadata`). With an authorized test
credential and the disposable GitHub fixture configured, run `bun run test:e2e:playbooks` (or use `--list` and
`--only id,id` to target gaps). Live tests start their own servers; they do not use the operator's OpenCode service.
The default playbook selection is the 25 MVP scenarios; Benny remains separately opt-in.

### Remaining verification and deployment gaps

- **MVP:** The paid account probes, positive real-model cross-vendor Arena judge, and the unfinished playbook cases
  above remain open. The Fable escalation condition and other model judgment gates remain instructions.
- **Outside MVP:** Origin and production Slack/Benny verification are deferred. An attached production browser
  was not tested; the open MVP Visual parity case uses the disposable HTML fixture.
- **Isolation:** Git worktrees and native permissions restrict mediated tool calls. Arbitrary shell processes in
  the same OS account are not isolated from one another by the plugin. A provisioned host needs separate process
  and credential boundaries for work that crosses trust levels. The run's grant is an audit record and an
  input to the playbooks, not a forge authorization token. Forge and deployment credentials must enforce their
  own limits on merge, force-push, deployment and protected branches.
- **Unattended recovery:** Native turns are interrupted with `resume: false`. A separately launched local
  background process may outlive the turn and must be accounted for by its control adapter or process isolation.
  A host that cannot confirm the stop is reported; the two-server tests did not simulate an unreachable
  production worker or inject a crash at every spawn step. A lost worker is replaced from published evidence.
- **Benny:** The marker check operates on the configured adapter's authenticated response. It does not authenticate
  Slack independently or give a worker credentials. Slack thread writes, tracker writes, existing-fix verification,
  UI media and draft-only forge policy still need the production integration checks described in the pack.

## Historical evidence from the earlier design

The remainder of this file records the earlier implementation and real-model runs. It is retained for
comparison; paths, counts and limitations below refer to that revision. Its section 34 verification plan had three statuses:

- **Verified**: a test in this repository exercises the behavior against a real OpenCode server and passes.
- **Partly verified**: the plugin's mechanism is tested, but the row also needs something no test here ran.
- **Not performed**: no test here establishes it.

Unit and integration tests use a scripted model. The opt-in end-to-end runs ([below](#end-to-end-runs-on-a-real-model))
drive the vendored playbooks on one inexpensive OpenAI model against a live, disposable GitHub repository. Their port
checks look for defects in this package. Their playbook checks record how closely that model followed the
instructions, which measures the model and the instructions together.

### Earlier test environment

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

### Earlier test commands

```sh
bun install
bun run typecheck            # src and tests against the published 2.4.3 types
bun run vendor:check         # the shipped tree against the pinned snapshot and every substitution
bun test test/unit           # 65 unit tests
bun run test:integration     # 45 tests against private OpenCode 2.4.3 instances
bun run test:vendored        # upstream's own suites, unchanged, run the way upstream runs them
```

The end-to-end tests are opt-in and write to the disposable repository. With the current runner, supply a test
credential as described above before using these commands:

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

### Historical section 34 rows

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

### End-to-end runs on a real model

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

### Historical implementation findings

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

### Defects found and fixed in the earlier runs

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

### Limitations at the earlier revision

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
