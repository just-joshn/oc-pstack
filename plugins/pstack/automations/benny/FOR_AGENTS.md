# benny automation intent

**OpenCode V2 (Conditional):** Dormant pack, not a discovered slash skill. Copy source-managed pack to .opencode/automations/benny/; keep secrets and user config outside it. Merge project plugins array without replacing unrelated entries; commit pack, plugin selection and secret-free config before enabling. Use V2 native automations. MCP event watch creation requires an authorized local session and connected server advertising push delivery; otherwise use an explicitly agreed supported trigger or stop. Slack and tracker MCP/driver must actually provide required operations. Keep original thread coordinates immutable; trusted marker, ownership, existing-change verification, twice-repro, media and read-only cross-check; draft PR only; no merge/deploy; subagents lack Slack post access and credentials. No Slack setup or automation creation was performed.

## the flow at a glance

1. **Point OpenCode at FOR_AGENTS.md; copy pack to .opencode/automations/benny/** (see "for the agent" below).
2. **Configure repo, thread, tracker, control adapter, feature map; add plugin in project config.**
3. **Fresh project-scoped OpenCode session verifies dependencies; fail closed if missing.** If no, **Stop; explain missing dependency.** If yes; commit before enable, continue.
4. **Commit config; native MCP push event or explicitly configured supported trigger.**
5. **Native automation 1: classify, duplicate search, route; one thread reply with marker.** The marker is one of **[benny:bug] / [benny:performance] / [benny:other]**. On other: **Other classification: no fix.** On a trusted bug / performance marker, automation 2 proceeds. Automation 2 may also start from the same report or supported configured trigger, but it still waits for the marker.
6. **Native automation 2: wait for trusted marker; check ownership / existing PR.** Only after trusted marker does it check ownership.
7. **Someone clearly owns fix?** If yes, stop (step 11). If no, check for an existing change.
8. **Existing PR/commit?** If yes, **Verify existing change, do not author over it.** If no, reproduce.
9. **Reproduce twice on real UI; screenshots/video/read-only state cross-check.**
10. **Confirmed repro?** If no, stop (step 11). If yes, **One bounded root-cause fix; practical regression tests; optional TDD.** Then **Before/after proof passes?** If yes, **Draft PR only; thread evidence; no merge or deploy.** If no, stop.
11. **Stop/report evidence; no competing or unverified PR.**

Subagents may help, but they lack Slack post access and Slack credentials.

## what i want to automate

i want two opencode automations that work together in one slack issue channel.

### automation 1: triage issue reports

- trigger: when someone posts a new top-level report in my configured source slack channel, i want this automation to start on that report and keep its original thread coordinates.
- behavior: i want it to read the thread and attachments, classify the report as a bug or performance issue, feature request, question or feedback, or reroute, and trace the likely owning layer before routing.
- tracker: i want it to search my configured tracker for duplicates, update a confident duplicate, and create a ticket only for a clear net-new bug.
- tools: i want slack thread read and reply access, my configured tracker integration, and my optional routing map.
- outcome: i want exactly one reply in the source thread with a short verdict and `[benny:bug]`, `[benny:performance]`, or `[benny:other]`. a bug or performance marker may include the tracker url.
- boundary: i never want this automation to post a root message in the source channel.

### automation 2: reproduce and fix confirmed bugs

- trigger: i want this automation to start from the same new top-level report, or another supported trigger chosen during setup, then wait for the trusted triage marker in the original thread.
- gates: i want it to stop when someone clearly owns the fix. if an existing pull request or merged commit may fix the report, i want verification instead of a competing change.
- behavior: i want it to use my configured control adapter and feature map, reproduce the exact symptom twice through the real ui, and capture screenshots, video, and a read-only state cross-check.
- fix: i want it to verify existing pull requests without authoring over them. after a confirmed repro, it may attempt one bounded root-cause fix, add a regression test when practical, use tdd if it helps, smoke the blast radius, and open a draft pull request only when before-and-after proof passes.
- tools: i want slack thread read and reply access, repository and history access, draft pull request creation, my configured tracker, and my control adapter.
- outcome: i want evidence and a verified result in the source or optional operations threads, plus an optional draft pull request. updates should be concise.
- boundary: i never want this automation to post a root message in the source channel.

### shared rules

- i want the source channel and root thread coordinates to stay immutable for the whole run.
- i treat utility and debug bots as evidence, not delegation or fix ownership.
- i allow subagents to help, but they cannot post to slack or receive slack credentials.
- i want this entire pack committed at `.opencode/automations/benny/` in the target repository. its `SKILL.md` files are direct automation instructions, not registered plugin skills.
- i want pstack enabled through the target repository's committed `opencode.jsonc` plugin entry only for shared dependencies such as `why`, `tdd`, `unslop`, and the required principle skills.
- i want each live automation prompt to read its committed operational file directly. i do not want plugin cache paths, copied excerpts, or slash-skill discovery.
- i keep user-owned configuration, feature maps, routing maps, and secrets outside `.opencode/automations/benny/` so pack refreshes cannot overwrite them.
- i want both automations to fail closed when channel coordinates, tracker access, the control adapter, or the feature map are missing or uncertain.
- i want draft pull requests only. do not merge or deploy.

### my configuration

- source slack channel: `<channel>`
- optional operations channel: `<channel or none>`
- repository and default branch: `<repo>`, `<branch>`
- tracker: `<type, team, project, labels, intake status>`
- routing map: `<path or none>`
- triage identity: `<slack identity>`
- control skill: `<configured skill or adapter>`
- feature map: `<committed same-repo path outside the copied pack, or behavior to paraphrase>`
- models: `<triage, reproduce, code, media review>`
- status emoji strings: `<seen, reproducing, reproduced, blocked, fixing, failed, pull request opened>`
- budgets: `<polling, verdict wait, follow-up, repro, rejection, fix>`
- optional bot token capability: `<none, file download, or editable operations status>`

start from [`configuration.example.yaml`](./templates/configuration.example.yaml) and [`feature-map.example.md`](./skills/reproduce-and-fix-issues/references/feature-map.example.md). copy and fill them outside this pack, for example under `.opencode/benny/`. keep secret values in a secret manager or environment.

## for the agent

the human enters setup by pointing opencode at this file. do not look for or invoke a discovered benny slash skill.

1. ask which repository will run the automations.
2. treat the directory containing this `FOR_AGENTS.md` as the source pack.
3. merge the entire source pack into `<target-repository>/.opencode/automations/benny/`.
4. preserve every destination-only file. never delete unrelated files or overwrite user-owned configuration, feature maps, or routing maps.
5. when an existing destination file at a source-managed path differs, review the diff and merge without discarding local edits. if ownership is ambiguous, stop and ask before replacing it.
6. verify that the copied `FOR_AGENTS.md` and `skills/setup-benny/SKILL.md` exist in the target repository.
7. read and follow `.opencode/automations/benny/skills/setup-benny/SKILL.md` directly from the target repository.

i want you to merge this entry into the target repository's `opencode.jsonc` (or its existing `opencode.json`):

```jsonc
{
	"plugins": ["./plugins/pstack"]
}
```

the path is relative to the project config; use the path where the pstack package lives in the target repository. preserve every unrelated setting and plugin. preserve comments and valid jsonc syntax when the existing file uses jsonc.

i want verification from a fresh agent rooted in the target repository. confirm that pstack's `why`, `tdd`, `unslop`, and the principle skills used by benny resolve in project scope. do not count skills loaded from the current session or a user-scoped install.

if project-scoped plugins are unavailable or any shared dependency does not resolve, stop and explain what failed. do not add `.opencode/automations/benny/skills/` to a skill root or expect its files to appear in the skill list.

tell me that `opencode.jsonc`, `.opencode/automations/benny/`, and any referenced secret-free configuration must be committed before either automation is created. do not create or update an automation until i explicitly ask.

for first-time creation, use native Code Mode `tools.automation.create` from a local opencode session once for triage and once for repro and fix. opencode has no automation draft editor, so show me each complete automation in chat, and get my approval and readiness check for the first before creating it and before starting the second.

paraphrase this intent and the finished configuration into each automation's prompt. the triage prompt must read and follow `.opencode/automations/benny/skills/triage-issue-reports/SKILL.md`. the repro prompt must read and follow `.opencode/automations/benny/skills/reproduce-and-fix-issues/SKILL.md`. use these repo-relative paths only after `git` confirms they are committed in the repository where the automation will run.

for existing automations, list them with native Code Mode `tools.automation.list`. opencode cannot edit an automation in place, so validate the configuration, review the concise field checklist in the copied setup file with me, and with my approval pause each old automation, create its corrected replacement, and delete the old one once the replacement passes. never leave two active.
