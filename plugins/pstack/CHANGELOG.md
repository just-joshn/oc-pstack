# Changelog

## 0.2.1 - 2026-12-02

### Fixed

- **Authorization & worker isolation:** Enforce tool-call checks in `tool.hook("execute.before")` (`checkTool`) so held, stopped, or completed workers cannot invoke state-changing tools and Arena/Eval judges cannot invoke write tools or session-reading tools (`opencode_session_search`, `opencode_session_read`) either directly or through Code Mode. Harden `edit`, `shell`, and `cd` checkout fencing with canonical `realpath` checks and reject remote `machine:` prefixes on local workers.
- **Model resolution & fallback:** Strip regional and gateway provider prefixes (`us.anthropic.`, `eu.anthropic.`, `global.anthropic.`, etc.) when resolving model families and vendors, recognize OpenCode 2.4.3's Claude Fast tier on `canonical === "anthropic"` providers, track runtime-rejected models per run (plus `pstack_spawn` `exclude` retries) across the entire fallback chain (`role -> skill fallback -> same family -> omit model`), exclude restricted Fable models in `nearest()`, and fix the toggle-only `"thinking"` variant validation catch-22.
- **Worker lifecycle & placement:** Refresh role-agent variants on cold worker location registration and before reusing cached profiles, ignore `mode` in `sameProfile()`, fix parent-model catalog checks, preserve `depth`, `ownerID`, and `remote: false` on local independent workers while enforcing depth limits, pass `branch: targetSha` to local `ctx.worktree.create()` (failing fast on bad refs), allow sanitized temp directories and explicit `model` overrides for `interrogate` reviewers, keep `fetchRemoteRef` private refs until remote worktree creation completes, recursively un-hold descendant workers on resume, interrupt running sessions without waking them on `pause` and `complete`, and add bounded exponential-backoff SSE reconnection in `watchRemote()`.
- **Continuation & history:** Deduplicate active timer ticks per run, scan all trailing user messages after the last assistant message in `checkQueuedWake()`, unconditionally clear `wake.idle` on `disarm()`, include a playbook re-read instruction in continuation wakes, fix local prior-run worker context lookups, canonical worktree matching, live-worker reporting under archived owners, and same-project cross-worktree remote context reads.
- **Mode & plugin setup:** Enforce `requireTodo` on direct `@poteto-mode` mentions, invalidate cached run state on change, track sessions receiving refreshed model entries, and await initial `refreshAgentModel()` during plugin `setup()`.
- **Benny & `create-skill`:** Allow Slack utility/debug bot replies in `check-verdict.ts` without returning `"invalid"` while still failing closed on malformed non-bot replies; include the bundled plugin `skills/` directory and `playbooks/` supporting paths in `create-skill/validate.ts` and require paired delimiters in skill references.
- **Playbooks, skills & docs parity:** Restore verbatim wording in `principle-sequence-verifiable-units` and `README.md`, align `playbooks/` (`shipping`, `eval`, `autopilot-full`, `worktree-cleanup`, `feature`, `bug-fix`, `babysit`), `references/bugbot-triage.md`, skills (`poteto-help`, `setup-pstack`, `swarm`, `arena`, `no-comments`, `control-ui`), Benny templates/docs, guides, and `CONFORMANCE.md` with `opencode-v2-native-pstack-flowcharts.md` and OpenCode 2.4.3 semantics.

## 0.2.0 - 2026-12-02

### Adherence to `opencode-v2-native-pstack-flowcharts.md`

- **Breaking:** Bug fix, Perf issue, Feature, Refactoring, Autopilot-full, Opening a PR, the Non-negotiables, `no-comments` and Benny's fix step carry the design's labels again. Bug fix and Perf issue delegate implementation to their configured role and run `architect` across a function boundary. Bug fix writes the failing test first when a cheap local test path exists. Feature requires `arena` when the implementation has multiple valid shapes. Refactoring pins behavior with a characterization test, snapshot or equivalence harness before any move. Opening a PR uses the `type(scope): subject` title and the six-heading body. The `/deslop` trigger fires before commit and `no-comments` before review.
- The plugin now follows the design verbatim. `test/unit/flowcharts.test.ts` requires every node label, edge condition and obligation paragraph of the 42 charts in the shipped files, in chart order, along with the design's package layout, skill set, commands, agents, configuration example and default model table.
- **Breaking:** the package moved to `plugins/pstack/`, named `opencode-pstack`, with `index.ts` exporting `Plugin.define({ id: "pstack", setup })`. Configure it as `"plugins": ["./plugins/pstack"]`. The RPC ID and session metadata keys are now `pstack`.
- **Breaking:** removed the Team Kit skills and agents the design does not list (`check-compiler-errors`, `fix-ci`, `fix-merge-conflicts`, `get-pr-comments`, `loop-on-ci`, `make-pr-easy-to-review`, `new-branch-and-pr`, `pr-review-canvas`, `review-and-ship`, `run-smoke-tests`, `thermo-nuclear-code-quality-review`, `verify-this`, `weekly-review`, `what-did-i-get-done`, `workflow-from-chats`, and the `ci-watcher` and `thermo-nuclear-code-quality-review` agents). `control-ui`, `control-cli`, `deslop` and `create-skill` stay bundled.
- Add `commands/`, one explicit same-session command per indexed skill and `/deslop`. Principle leaves are no longer slash commands.
- Register a hidden native agent for each role, panel seat and job level, carrying its model; `inherit-parent` and `auto` carry none and inherit the parent's. The final model fallback omits the model instead of pinning the parent's.
- Read the role file from the directory `opencode debug paths config` reports, including `OPENCODE_CONFIG_DIR`.
- Playbooks and skills now state each chart's steps and branches, for example: the native todo list is copied first; test-first comes before the fix; Perf issue and Hillclimb end by opening a PR; Babysit checks conflicts and CI only in `drive`; Shipping retargets only the next PR; Autopilot-full holds at a third rebase; Autopilot-stack restacks above a changed lower PR.
- `tdd` restores the cheap-test guard, `deslop` diffs against main, `control-ui` documents the optional native desktop browser, and `references/watch-pr.md` documents the watcher's contract.
- `worktree-audit.sh` no longer fetches or writes refs. It holds untracked scratch and checkouts used by active sessions or live workers, compares paths canonically, and treats a closed, unmerged PR as unmerged.
- Restore `watch-pr`'s `package.json`, `bun.lock` and `tsconfig.json` to the pinned revision.
- Arena and Eval candidates may use a sanitized temporary directory outside any checkout, even from a repository session.
- The `create-skill` validator also checks supporting files named in code spans and skills named for loading.

### Added

- Add `scripts/derive-rules.ts`, which turns direct edits of vendored files into exact-match substitution rules and checks that `bun scripts/vendor.ts` reproduces them byte for byte.
- Bundle `/create-skill` with a validator for skill metadata, local references, and links to other skills.
- Add `pstack_history` for project-scoped session history, worker transcripts, and worktree inventory.
- Add `pstack_run schedule` for run-bound native timers and authorized MCP event watches.
- Add `bun run test:e2e:providers` to check the OpenCode catalog and verify provider access, including Claude's reported Fast speed.

### Changed

- `/setup-pstack` writes `pstack/models.json` and still reads the legacy Markdown config when JSON is absent. Setup and todo-dependent commands check that OpenCode's todo tool is enabled.
- Writable workers get separate checkouts by default. Shipping, Autopilot, and Swarm's remote path verify the repository, pushed ref, exact commit, and worker host before starting. Missing required remote placement blocks the run.
- Holds interrupt nested workers and disarm scheduled wakes. Releasing a hold requires operator approval. Arena admits only read-only judges from a confirmed different model vendor.
- Benny checks Slack verdicts against the original thread and configured triage author before acting on them.
- Pin the vendored source to `43fc4fd` and document verification against all 42 flowcharts and the remaining deployment gaps in [CONFORMANCE.md](./CONFORMANCE.md).
- The live playbook runner covers the 25 MVP scenarios by default, verifies the model before starting, and stops admitting new cases on provider quota errors. Benny remains opt-in.

### Fixed

- Stopping a run, deleting its owner session or starting a new run over a stopped one finishes grant revocation, worker halt and automation disarm even after a crash. The run records the pending cleanup and the next start, deletion or reconcile completes it. A disarmed automation is deleted before its record clears.
- Reconcile disarms recorded automations that OpenCode deleted, not only those that finished. A wake from a run's own automation is admitted without the `pstack wake` prefix.
- `ensureRun` and `pstack_spawn` open a fresh run when the caller's last run is closed, instead of attaching new workers to it.
- `bun scripts/vendor.ts` refuses to overwrite or remove a file with local changes, an untracked path it never wrote, or a path behind a symlinked parent. `scripts/derive-rules.ts` writes `upstream/substitutions.yaml` only after the candidate rebuild reproduces every edit, and fails if the file changed meanwhile.
- Recognize OpenCode 2.4.3's advertised Claude Fast mode from its underlying model ID and request settings. `/setup-pstack` distinguishes catalog availability from account entitlement.
- Keep Arena artifacts and rationales in each candidate's checkout, and assign Interrogate reviewers their configured seats.
- Make the native todo step explicit for read-only playbooks and schedule Autonomous run wakes on the run `/poteto-mode` already opened.
- Use native OpenCode subagent frontmatter and preserve the configured agent's permissions when pstack selects a role model. Follow-ups to older workers retain their session and model.
- Resolve placed workers after the destination loads its agents and models. A cancelled placement cleans up the unstarted worker.
- Honor `metadata.opencode/autoinvoke` precedence and native skill permissions. `/poteto-mode --on` follows the current location's skill definition, including project overrides.
- Document the supported local-directory install and use `@skill-id` for skills authored outside the plugin.
- Importing `opencode-pstack/rpc` loads only the RPC contract, not the run-state implementation.
- Document the per-host `headers` option that remote OpenCode servers need for Basic auth.
- A continuation round that records its run as complete, blocked or held keeps its own steps and tools. OpenCode runs the context hook for every tool-driven step, so only a wake whose round has not started is cancelled.
- A plain rejection of a native `subagent` call reaches OpenCode unchanged, so it ends the step as OpenCode documents.
- Placement passes the tool's cancellation signal to the session requests its cleanup can undo.
- `pstack_models write` checks the role file's directory against `external_directory` before its `edit` rule, as OpenCode's file tools do.
- Persistent mode admits a prompt without `poteto-mode` only when the location, a policy or the user refuses the skill. Other failures propagate.
- A read-only worker's session denies the OpenCode tools that change state without requesting a permission, such as worktree creation, automations and session changes.
- Read a model's `canonical` field as the built-in provider it inherits from, and restrict Fable outside panels on the Claude Agent route too.
- A `/poteto-mode <task>` sent with queue delivery adds no compaction pointer to the work that runs before it.
- Correct OpenCode wording in the bundled text: hidden skills also load by ID or `@skill-id`, the role file is in OpenCode's global config directory, `opencode api` selects a location with `location[directory]`, automation tools are Code Mode tools, and an alias role passes the parent's model.

## 0.1.0 - 2026-12-01

Initial version of `oc-pstack`, a native OpenCode 2.4.3 server plugin based on Cursor pstack 0.15.50 and Cursor Team Kit 1.2.0.

### Added

- Run any of the 22 pstack playbooks with `/poteto-mode`, either for one task or as a persistent session mode. Playbooks use OpenCode's native to-do lists and subagents.
- Choose models and reasoning budgets by role with `/setup-pstack`. Arena, Swarm, and Interrogate use those roles for parallel attempts, delegation, and independent review.
- Place workers in the current checkout, native Git worktrees, prepared directories, or configured OpenCode hosts.
- Track runs and workers across restarts, request operator approval for gated actions, and continue runs through idle hooks, timers, or authorized MCP event watches.
- Bundle `watch-pr` for GitHub PRs and stacks, and the opt-in Benny automation pack for Slack issue triage and reproduction.
- Ship all 18 Team Kit skills and both of its agents, with upstream licenses and a reproducible record of the port's substitutions.

### Known limitations

- Benny requires an MCP server that pushes Slack message events. OpenCode 2.4.3 has no webhook trigger for `make-bot-ui`.
- Worker file edit rules do not sandbox shell commands.
- The initial end-to-end playbook runs used a single OpenAI model. See [CONFORMANCE.md](./CONFORMANCE.md) for the latest results and coverage limits.
