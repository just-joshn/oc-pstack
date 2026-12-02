# watch-pr executable contract

How agents run and read the GitHub PR watcher at `scripts/watch-pr/watch-pr`. The source is `scripts/watch-pr/cli.ts`, `scripts/watch-pr/policy.ts`, `scripts/watch-pr/types.ts` and `scripts/bootstrap.ts`. When this page and the code disagree, the code wins.

Run it through the native `shell` tool from the skill directory, for example `skills/poteto-mode/scripts/watch-pr/watch-pr --pr 123`, or as a native background `shell` job for long polls. It needs `bun` and an authenticated `gh` CLI. The watcher covers GitHub only.

## Entry and policy

**OpenCode V2 (Preserved):** Retain upstream Bun/TypeScript watch-pr executable, bootstrap, package manifest and lockfile at the pinned revision; invoke through native shell. Defaults: poll 60 s, sweep 300 s, timeout 0, max query errors 5. JSON/NDJSON default; --pretty optional. Bootstrap failure throws, not a ready result. No claim of copying or executing code in this flowchart deliverable.

1. **watch-pr (Bun)**: the `watch-pr` file is a `#!/usr/bin/env bun` script. It runs the bootstrap, then imports `cli.ts` and sets the process exit code to what `main` returns.
2. **ensureDependenciesInstalled()** (in `scripts/bootstrap.ts`) computes an install key: a SHA-256 over `scripts/package.json` and `scripts/bun.lock`.
3. **commander + package.json/bun.lock hash match?** If yes (commander is installed in `scripts/node_modules` and the stored key in `node_modules/.poteto-mode-tools-install-key` equals the current key), go to step 5. If no, go to step 4.
4. **bun install --frozen-lockfile; write key; restart.** The install runs in `scripts/`. If it exits nonzero, or completes without installing commander, the bootstrap throws an error and the watcher prints no verdict. A bootstrap failure is never a ready result. On success it writes the key, then it will restart on success: it re-runs watch-pr (Bun) with the same arguments and exits with the child's exit code.
5. **main(argv): parseArgs** parses the flags with commander:

   | Flag | Default | Meaning |
   | --- | --- | --- |
   | `--owner <owner>`, `--repo <repo>` | from the current checkout | GitHub repository |
   | `--pr <number>` | the current branch's PR | pull request number (`#` prefix allowed) |
   | `--stack` | off | watch the connected open stack; conflicts with `--queued-stack` |
   | `--queued-stack` | off | watch the captured stack until all PRs merge |
   | `--stack-prs <n,...>` | none | frozen bottom-to-top queue; requires `--queued-stack`; no duplicates |
   | `--interval <seconds>` | 60 | poll interval |
   | `--sweep-interval <seconds>` | 300 | whole-stack sweep interval (queued mode) |
   | `--timeout <seconds>` | 0 | deadline; 0 disables it |
   | `--max-query-errors <count>` | 5 | consecutive query-error budget |
   | `--status-only` | off | print one status table and exit 0 |
   | `--allow-draft` | off | do not treat a draft as a merge gate |
   | `--pretty` | off | render human text instead of JSON |

6. **Arguments valid?** On no / help, stop at **Exit 64 (parse error); help exit 0**: commander prints its message to stderr and `main` returns 64 for any parse error, or 0 for `--help`. On yes, continue.
7. **resolveContext; frozen --stack-prs or discoverStack.** `resolveContext` resolves the owner, repo and seed PR (the `--pr` value, else the first `--stack-prs` entry, else the current branch). A `--stack-prs` list is used as given, frozen. Otherwise single mode watches the seed PR and stack modes call `discoverStack`.
8. **Context query successful?** On no: WatcherQueryError, the watcher prints **BLOCKER status-query; exit 7** and returns 7. On yes, choose the runner.
9. **queued-stack and not statusOnly?** If yes, **runQueued** watches the frozen queue. If no, **runSimple** handles single, stack and every `--status-only` run.
10. **renderPretty or renderJson; emit terminal verdict.** Progress events print as they happen; the run ends with one terminal verdict. JSON is the default: one object per line (NDJSON while polling), each with `schemaVersion: 1`, `sequence`, `observedAt`, `mode`, `kind`, `terminal`, and `exitCode` on terminal verdicts. `--pretty` renders human text instead.
11. **return verdict.exitCode** as the process exit code.

## Terminal and polling results

**OpenCode V2 (Preserved):** Keep exact verdict strings and numeric exits. Single/stack READY is not queued-stack COMPLETE; status-only exit 0 is not evidence of ready. Preserve query retry and frozen queue semantics. Top-level projection, not exhaustive TypeScript branch trace.

1. **readSnapshot / classifyPr / selectTierMajorStackDecision.** Each poll reads every watched PR (`readSnapshot`), then classifies a single PR (`classifyPr`) or picks the stack decision (`selectTierMajorStackDecision`). Queued mode reads a whole-stack sweep every `--sweep-interval` seconds and polls only the frontier PR in between.
2. **--status-only?** If yes: **STATUS; exit 0**, one status table. It reports state only and is not evidence that anything is ready. If no, go to step 3.
3. **Decision / queue evaluation.** Branch on the decision:
   - ready: **READY; exit 0 (single/stack)**. Single and stack runs end here when every watched PR is ready or merged.
   - all merged: **COMPLETE; exit 0 (queued-stack)**. Only a queued-stack run ends with COMPLETE, when every PR in the frozen queue has merged. READY is not COMPLETE.
   - blocker: **BLOCKER: conflicts 2; threads 3; failing checks 4; merge gate 6**. Merge conflicts exit 2, unresolved review threads exit 3, failing or GitHub-rejected checks exit 4, a merge gate (closed without merge, draft PR unless `--allow-draft`, changes requested) exits 6.
   - pending / advance: **WAITING / ADVANCE; poll or sweep**. WAITING means checks are pending or the merge queue is still landing. ADVANCE (queued mode) means the frontier PR merged and the next PR is now the frontier. Sleep `--interval` seconds; on the next poll go back to step 1.
   - deadline: **TIMEOUT; exit 5**, when `--timeout` is above 0 and has elapsed.
4. On a query failure in any read: **RETRY on query failure; BLOCKER status-query exit 7 at budget**. While the retry budget remains (the failure is retryable and consecutive failures are below `--max-query-errors`), the watcher emits RETRY with `consecutiveFailures` and `retryInSeconds` (backoff `min(max(interval, 60) × 2^(failures−1), 300)` seconds) and reads again. A non-retryable failure or an exhausted budget ends with BLOCKER status-query, exit 7. A deadline that passes during retries ends with TIMEOUT, exit 5. A successful read resets the count.

Pass the same `--stack-prs` list, bottom-to-top, each time you restart a queued watcher; the queue is captured once and never rediscovered.
