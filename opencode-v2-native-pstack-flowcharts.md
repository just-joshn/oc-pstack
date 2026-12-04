# pstack for OpenCode V2.4.3: native behavioral parity architecture

This is a hypothetical native OpenCode V2.4.3 design, not an installed or published plugin. The sole behavioral baseline is the preceding 42-chart Cursor pstack 0.15.51 reference, commit aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb. All 42 charts retain their original node IDs and transition topology (361 nodes, 366 transitions). Unchanged workflow labels remain identical; platform-specific labels are adapted. The original diagrams condensed upstream source instructions; this port does not establish verbatim full-source equivalence. Native interfaces are sourced from official OpenCode documentation. Required port-owned functions, provider mappings and remote infrastructure are design obligations, not claimed existing implementations.

Baseline: [Cursor pstack 0.15.51 pinned commit](https://github.com/cursor/plugins/commit/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb). Target: [official OpenCode changelog](https://opencode.ai/changelog).

### Native interface contract (proposed, not implemented)

| Area                         | Cursor baseline                                                       | OpenCode V2 target                                                                                                                                               | Parity requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Official evidence                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package / install            | Cursor plugin manifest and /add-plugin                                | Local package with index.ts or server export; Plugin.define({ id: "pstack", setup }); native plugins array. Proposed npm name opencode-pstack (not published).   | Preserve MIT notices and bundle source resources, including all skills, agents and support files; no Cursor CLI or plugin-cache dependency.                                                                                                                                                                                                                                                                                                                                                                | [plugin](https://opencode.ai/docs/build/plugins/) · [config](https://opencode.ai/docs/plugins/)                                                                                                    |
| Skill catalog / invocation   | skills/; slash-only skills; Cursor mode                               | ctx.skill.transform plus real absolute SKILL.md paths; ctx.command.transform; explicit @skill-id or /command. Preserve autoinvoke flags.                         | Register all 24 principle leaves and listed skills. Keep non-autoinvoked skills hidden from automatic discovery but explicitly loadable; command executes in parent session. Persistent opt-in uses keyed session instruction, removed on exit.                                                                                                                                                                                                                                                            | [skills](https://opencode.ai/docs/skills/) · [commands](https://opencode.ai/docs/commands/) · [server](https://opencode.ai/docs/build/plugins/server/)                                             |
| Todos                        | todolist tool                                                         | experimental.todo: true (native V2 feature)                                                                                                                      | Check capability at setup. Copy prescribed steps first, including throughput checkpoint. Do not silently remove the list.                                                                                                                                                                                                                                                                                                                                                                                  | [migration](https://opencode.ai/docs/migrate-v1/)                                                                                                                                                  |
| Model configuration          | ~/.cursor/rules/pstack-models.mdc; Cursor slugs                       | Proposed plugin-owned config at <OpenCode config dir>/pstack/models.json; ctx.model.list(); ctx.agent.transform and reload.                                      | Role table and budget ladder unchanged; match available provider/model#variant and speed tier explicitly. Do not fabricate entitlement or map Fable and Opus as different vendors. Setup must expose missing roles, preserve aliases and confirm changes.                                                                                                                                                                                                                                                  | [models](https://opencode.ai/docs/models/) · [agents](https://opencode.ai/docs/agents/) · [server](https://opencode.ai/docs/build/plugins/server/) · [cli](https://opencode.ai/docs/cli/)          |
| Subagent / Task              | Task; subagent_type; run_in_background; Task resume                   | Native subagent configured agent IDs; native background sessionID; follow-up uses same sessionID. Code Mode execute can fan out independent calls.               | Keep parent ownership. No undocumented model, cloud or environment arguments. Register role/seat model variants in native agents; no fixed model for inherit-parent/auto. Use fresh agents unless original state is expensive to move.                                                                                                                                                                                                                                                                     | [tools](https://opencode.ai/docs/tools/) · [agents](https://opencode.ai/docs/agents/)                                                                                                              |
| Project and cloud workers    | Cursor Project worker; environment: cloud; cloud_base_branch          | Configured remote OpenCode V2 service, location-bound sessions via @opencode/client/API. Native local worktree/session for required local access.                | Provision runner outside OpenCode core; exact repo/ref/SHA, isolated writable checkout, installed same package and model access. Record server+session ID, parent ID, branch, worktree, deadline and receipts. Deliver results to parent. If required placement absent, report BLOCKED. No fake managed cloud.                                                                                                                                                                                             | [api](https://opencode.ai/docs/api) · [cli](https://opencode.ai/docs/cli/) · [server](https://opencode.ai/docs/build/plugins/server/)                                                              |
| Isolation and permissions    | agent mode; readonly judge; worker rules                              | Ordered native permissions, per-agent modes; ctx.permission.assert for custom tools; worktree/session APIs.                                                      | Retain permission prompts/denies and operator grants; no autoapproval. Deny question in delegates except stated setup/intent cases; readonly judges deny writes, side-effecting shell and MCP. Readonly verifiers that need to run checks use separately scoped execution permissions. Protect other worktrees using process/credential isolation as well as agent rules. ParentID only links child at parent location; move before work or create independent location-bound session with tracked parent. | [permissions](https://opencode.ai/docs/permissions/) · [agents](https://opencode.ai/docs/agents/) · [server](https://opencode.ai/docs/build/plugins/server/) · [api](https://opencode.ai/docs/api) |
| Loop / wake / stop           | Cursor /loop; watcher agents; root /loop 1h                           | OpenCode native automations; timer/interval/cron; authorized MCP event watch. ctx.experimental.automation.create/list/delete available from 2.4.1.               | Bind wake to original session/run, single active tick, durable predicate and stop flag; reload playbook each root audit. Native watcher and fallback heartbeat. Stop/pause/delete on completion or operator hold. Server must remain available. No perpetual work after hold.                                                                                                                                                                                                                              | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog)                                                                                                                   |
| Audit / history              | Cursor workspace agent-transcripts, root agent store                  | ctx.session.list/context; scoped API log when supported; ctx.storage for run registry; decision.tsv and durable push receipts.                                   | Use project+directory filters and known worker IDs. Do not scan other projects. Root audit uses actual side effects not summary text. Keep TSV, commit ordering, resume notes and existing proof obligations.                                                                                                                                                                                                                                                                                              | [server](https://opencode.ai/docs/build/plugins/server/) · [api](https://opencode.ai/docs/api)                                                                                                     |
| Proof / cleanup dependencies | cursor-team-kit: control-ui, control-cli, deslop; Cursor create-skill | Bundle these three skills with original behavior; port-owned create-skill authoring utility for V2 SKILL.md. Optional native browser or project CDP/PTY harness. | No new gate or weaker verification. Preserve real target surface and TDD, no-comments, benchmark-checklist. Do not assert create-skill is built in.                                                                                                                                                                                                                                                                                                                                                        | [skills](https://opencode.ai/docs/skills/) · [tools](https://opencode.ai/docs/tools/) · [commands](https://opencode.ai/docs/commands/)                                                             |
| Forge / watcher              | gh, Origin, Git, Bun watch-pr                                         | Same external binaries and pinned Bun/TypeScript source; native shell, V2 scheduled watcher.                                                                     | No need for Cursor CLI or Graphite. Keep exact flags, exit codes, patch-id checks, stack ceiling and no-merge variants. Check tool availability, no fake green.                                                                                                                                                                                                                                                                                                                                            | [tools](https://opencode.ai/docs/tools/) · [api](https://opencode.ai/docs/api)                                                                                                                     |
| Benny                        | Cursor automations; .cursor/settings.json; .cursor/automations/benny  | Dormant .opencode/automations/benny pack, native plugins array and V2 automations plus configured Slack/tracker MCP.                                             | Preserve exact marker and ownership/verification gates, draft-only exception, immutable thread and credential restrictions. No event permission bypass; fail closed when prerequisites are missing.                                                                                                                                                                                                                                                                                                        | [config](https://opencode.ai/docs/plugins/) · [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog) · [mcp](https://opencode.ai/docs/mcp-servers/)                      |

### Proposed local package layout

```text
plugins/pstack/                # proposed local package
  package.json                 # MIT, exports server entry, compatible @opencode/plugin
  index.ts                     # Plugin.define({ id: "pstack", setup })
  skills/                      # all pstack leaves, playbooks and bundled dependencies
    poteto-mode/
      SKILL.md
      worker.md
      playbooks/
      references/
      scripts/                 # retained watch-pr; adapted worktree-audit.sh
    control-ui/SKILL.md
    control-cli/SKILL.md
    deslop/SKILL.md
    create-skill/SKILL.md      # proposed authoring dependency
  agents/                      # poteto-agent, comment-sicko, role variants
  commands/                    # explicit same-session skill commands
  automations/benny/           # dormant pack; not registered as skills
  src/                         # model, session, placement, wake and audit adapters
```

### Native local configuration example (requires implementing package)

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./plugins/pstack"],
  "experimental": { "todo": true }
}
```

### Source-derived flowcharts

## Entry, routing and ownership

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [plugin](https://opencode.ai/docs/build/plugins/) · [commands](https://opencode.ai/docs/commands/) · [skills](https://opencode.ai/docs/skills/) · [server](https://opencode.ai/docs/build/plugins/server/) · [migration](https://opencode.ai/docs/migrate-v1/)

**Native.** Selection remains agent judgment, not an implemented classifier. Register the package with Plugin.define and the skill/command/agent transforms. /poteto-mode explicitly loads the hidden skill in the current session, never as a delegated command. @poteto-mode is the native explicit skill mention. For a persistent opt-in mode, attach a keyed session instruction with ctx.session.instructions.entry.put and remove it on exit. Do not change the default primary agent globally. Enable experimental.todo: true; stop setup if the required todo capability is unavailable.

```mermaid
flowchart TD
  n_install["Install local V2 plugin via plugins array; Plugin.define"]
  n_setup["/setup-pstack (optional)"]
  n_defaults["Role defaults or pstack/models.json in OpenCode config dir"]
  n_entry["/poteto-mode in current session; load skill explicitly"]
  n_first["Restate the user’s goal and smallest change"]
  n_route{"Match the task to a playbook"}
  n_playbook["playbooks/&lt;title&gt;.md"]
  n_fallback["figure-it-out"]
  n_todo["Copy steps into native todo list first (experimental.todo: true)"]
  n_parent["Parent session owns playbook, todos and subagent spawns"]
  n_trigger["Non-negotiables and applicable principle leaf skills"]
  n_delegate["Native background subagent / isolated OpenCode worker session"]
  n_execute["Parent executes and reviews; playbook-specific gates"]
  n_reply["unslop; evidence and principles in reply"]
  n_install -->|"user chooses"| n_setup
  n_install -->|"skip setup"| n_defaults
  n_setup --> n_defaults
  n_defaults -->|"user invokes"| n_entry
  n_entry --> n_first
  n_first --> n_route
  n_route -->|"matching"| n_playbook
  n_route -->|"large / cross-cutting / unattended / unmatched"| n_fallback
  n_playbook --> n_todo
  n_fallback -->|"design phases"| n_todo
  n_todo --> n_parent
  n_parent --> n_trigger
  n_trigger -->|"delegated step"| n_delegate
  n_trigger -->|"parent step"| n_execute
  n_delegate --> n_execute
  n_execute -->|"when selected playbook ends"| n_reply
```

## Playbook routing: investigation, diagnosis and design

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [skills](https://opencode.ai/docs/skills/)

**Preserved.** Same 22 playbooks and routing categories as the baseline. This grouping is only for reading the reference, not a priority rule.

```mermaid
flowchart TD
  n_r{"Match task to a playbook"}
  n_p0["Investigation"]
  n_p1["Bug fix"]
  n_p2["Perf issue"]
  n_p3["Hillclimb"]
  n_p4["Runtime forensics"]
  n_p5["Trace forensics"]
  n_p6["Prototype"]
  n_p7["Feature"]
  n_p8["Refactoring"]
  n_p9["Visual parity"]
  n_r --> n_p0
  n_r --> n_p1
  n_r --> n_p2
  n_r --> n_p3
  n_r --> n_p4
  n_r --> n_p5
  n_r --> n_p6
  n_r --> n_p7
  n_r --> n_p8
  n_r --> n_p9
```

## Playbook routing: authoring, evaluation and delivery

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [skills](https://opencode.ai/docs/skills/)

**Preserved.** Same 22 playbooks and routing categories as the baseline. This grouping is only for reading the reference, not a priority rule.

```mermaid
flowchart TD
  n_r{"Match task to a playbook"}
  n_p0["Authoring a skill"]
  n_p1["Eval"]
  n_p2["Babysit"]
  n_p3["Shipping"]
  n_p4["Opening a PR"]
  n_p5["Autopilot-full"]
  n_p6["Autopilot-stack"]
  n_r --> n_p0
  n_r --> n_p1
  n_r --> n_p2
  n_r --> n_p3
  n_r --> n_p4
  n_r --> n_p5
  n_r --> n_p6
```

## Playbook routing: sessions and unattended work

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [skills](https://opencode.ai/docs/skills/)

**Preserved.** Same 22 playbooks and routing categories as the baseline. This grouping is only for reading the reference, not a priority rule.

```mermaid
flowchart TD
  n_r{"Match task to a playbook"}
  n_p0["Autonomous run"]
  n_p1["Session pickup"]
  n_p2["Pause safely"]
  n_p3["Multi-phase plan"]
  n_p4["Worktree cleanup"]
  n_r --> n_p0
  n_r --> n_p1
  n_r --> n_p2
  n_r --> n_p3
  n_r --> n_p4
```

## Non-negotiables: conditional skill routing

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [skills](https://opencode.ai/docs/skills/) · [commands](https://opencode.ai/docs/commands/)

**Native.** All triggers are independent and can co-occur. Register deslop, control-ui and control-cli as bundled skills with the original instructions and relative resources; they are not Cursor plugin dependencies at runtime. Preserve every trigger, all 24 principle leaves and the requirement to read each applicable leaf in full. Do not add global mandatory gates beyond those prescribed.

```mermaid
flowchart TD
  n_step{"Current task / playbook step"}
  n_prototype["prototype"]
  n_shape["Name the data shape first"]
  n_architect["architect"]
  n_swarm["swarm"]
  n_arena["arena"]
  n_interrogate["interrogate"]
  n_prose["unslop"]
  n_docs["technical-writing"]
  n_commit["/deslop (bundled native skill)"]
  n_review["no-comments"]
  n_control["control-ui or control-cli (bundled native skills)"]
  n_bench["benchmark-checklist"]
  n_babysit["Babysit"]
  n_shipping["Shipping"]
  n_bot["Judge each bot review comment on its merits"]
  n_long["show-me-your-work"]
  n_step -->|"empirical fork"| n_prototype
  n_step -->|"code"| n_shape
  n_step -->|"function boundary"| n_architect
  n_step -->|"fan-out"| n_swarm
  n_step -->|"bakeoff"| n_arena
  n_step -->|"contested design"| n_interrogate
  n_step -->|"prose"| n_prose
  n_step -->|"docs / PR / commits"| n_docs
  n_step -->|"before commit"| n_commit
  n_step -->|"before review"| n_review
  n_step -->|"shipping UI / IDE / CLI"| n_control
  n_step -->|"measured number"| n_bench
  n_step -->|"PR status"| n_babysit
  n_step -->|"landing a green stack"| n_shipping
  n_step -->|"bot review"| n_bot
  n_step -->|"long / unattended"| n_long
```

## Model setup and role resolution

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md) | [models](https://opencode.ai/docs/models/) · [agents](https://opencode.ai/docs/agents/) · [server](https://opencode.ai/docs/build/plugins/server/) · [cli](https://opencode.ai/docs/cli/) · [tools](https://opencode.ai/docs/tools/)

**Conditional.** The config path pstack/models.json under the directory returned by opencode debug paths config is a proposed plugin-owned file, not an OpenCode builtin. Preserve defaults revision 3, role names, budget and alias semantics. Discover real enabled provider/model references and variants; validate actual worker-location availability before dispatch. Do not use Cursor slugs as OpenCode IDs. A mapped fast tier must be documented and available; do not silently claim equivalence. Save the complete mapping atomically; reload role-agent definitions with ctx.agent.reload for future spawns; existing children retain their recorded model. Use native question only for setup choices or other explicit source exceptions.

```mermaid
flowchart TD
  n_start["/setup-pstack"]
  n_detect["Read ctx.model.list(); verify enabled provider/model#variant"]
  n_found{"Detected any?"}
  n_ask["Ask user for available model references"]
  n_load["Load role config; migrate recognized old defaults; drop retired roles"]
  n_budget{"large / medium / small"}
  n_apply["Apply budget; preserve custom families, lists and aliases"]
  n_confirm["Show roles and confirm"]
  n_valid{"Every real model/variant confirmed; effort at xhigh or below?"}
  n_write["Atomically write pstack/models.json; defaults: 3; refresh role agents"]
  n_verify["Offer verification skill if missing"]
  n_formal["Offer formal verification skill if missing"]
  n_start --> n_detect
  n_detect --> n_found
  n_found -->|"no"| n_ask
  n_ask --> n_load
  n_found -->|"yes"| n_load
  n_load --> n_budget
  n_budget -->|"xhigh / high / medium"| n_apply
  n_apply --> n_confirm
  n_confirm --> n_valid
  n_valid -->|"no"| n_confirm
  n_valid -->|"yes"| n_write
  n_write --> n_verify
  n_verify --> n_formal
```

## Delegation: role selection, kickoff and lifecycle

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md) | [agents](https://opencode.ai/docs/agents/) · [tools](https://opencode.ai/docs/tools/) · [server](https://opencode.ai/docs/build/plugins/server/) · [api](https://opencode.ai/docs/api) · [models](https://opencode.ai/docs/models/) · [permissions](https://opencode.ai/docs/permissions/)

**Conditional.** Native subagent calls always run in background, return sessionID and notify parent on idle. Use general for generalPurpose semantics; preserve poteto-agent and comment-sicko as configured subagents. The built-in subagent does not document a per-call model or environment argument: register per-role/seat agents with configured model or unset model for inheritance. Writable workers must have independent locations; use Git worktree creation and a location-bound session, or a linked child moved before code execution. For separate servers, use the V2 client/session API and a durable parent/worker registry; forward terminal reports to the parent. Remote execution is operator-provisioned, not a managed OpenCode cloud service. Never silently fall back from required remote execution. Keep first kickoff line verbatim with actual absolute package path, and locate the registered skill in that worker context if missing. Preserve model fallback, Fable exception, role effort ceiling, explicit permission boundaries, fresh-by-default and expensive-state-only resume.

```mermaid
flowchart TD
  n_start["Native subagent / isolated worker session requested"]
  n_route{"Routed workflow or direct delegate?"}
  n_routed["Respect routed skill agent ID and placement policy"]
  n_role["Read role config or mapped default; effort ≤ xhigh"]
  n_alias{"inherit-parent or auto?"}
  n_gp["general (or same-role derived agent); inherit parent model"]
  n_poteto["poteto-agent role variant; explicit provider/model#variant"]
  n_kick["Read &lt;path&gt;/worker.md before anything else."]
  n_spawn["Background session; isolated writes; file pointers; record sessionID"]
  n_reject{"Selected model/variant rejected?"}
  n_fallback["Never retry rejected reference; role → skill fallback → same family → omit model"]
  n_read["poteto-agent reads full SKILL.md; resolve registered package path; highest version if multiple; absent: stop"]
  n_report["Parent reviews diff; writes own summary"]
  n_more{"Next task / fix / retry?"}
  n_resume["Resume same sessionID only for costly agent-local state"]
  n_fresh["Fresh sessionID with original brief and later directives"]
  n_done["Return verified result"]
  n_start --> n_route
  n_route -->|"routed"| n_routed
  n_route -->|"direct"| n_role
  n_role --> n_alias
  n_alias -->|"yes"| n_gp
  n_alias -->|"no"| n_poteto
  n_routed --> n_kick
  n_gp --> n_kick
  n_poteto --> n_kick
  n_kick --> n_spawn
  n_spawn --> n_reject
  n_reject -->|"yes"| n_fallback
  n_fallback -->|"new model"| n_spawn
  n_reject -->|"no; poteto-agent only"| n_read
  n_reject -->|"no; other worker"| n_report
  n_read --> n_report
  n_report --> n_more
  n_more -->|"no"| n_done
  n_more -->|"state costly to move"| n_resume
  n_more -->|"default"| n_fresh
  n_resume --> n_report
  n_fresh --> n_route
```

## 01 · Investigation

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/investigation.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Read-only; no PR-opening transition appears. Native read/grep/glob and shell probes supply evidence; do not widen to code changes.

```mermaid
flowchart TD
  n_n0["Trace the code the question is about"]
  n_n1["Motivation question: why"]
  n_n2["throughput checkpoint: n/a, read-only investigation"]
  n_n3["Overview / Key Concepts / How It Works / Where Things Live / Gotchas; or recommendation + tradeoffs"]
  n_n4["Apply unslop to the reply"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## 02 · Bug fix

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/bug-fix.md) | [tools](https://opencode.ai/docs/tools/) · [api](https://opencode.ai/docs/api)

**Native.** Use bundled control skill on the actual target. A stubborn investigation uses a native automation wake-up rather than Cursor /loop. Ask the user to reproduce only after exhausting reachable control surface with a specific limitation. Original TDD staging and failing-before proof requirements stay intact.

```mermaid
flowchart TD
  n_r["Reproduce it yourself on the matching surface"]
  n_p{"Reproduced?"}
  n_s["Synthesize trigger / tighten conditions / instrument"]
  n_cause["Binary-search the cause; why for regression history"]
  n_prove["Confirm surviving mechanism with runtime evidence"]
  n_plan["Plan fix; architect if crossing function boundary"]
  n_tdd{"Cheap local test path?"}
  n_red["tdd: failing test first"]
  n_fix["Delegate implementation; bug-fix model"]
  n_verify["Verify on the same surface"]
  n_pass{"Original repro now passes?"}
  n_flag["Inconclusive or wrong-surface: flag; not a pass"]
  n_commit["Stage commits; failing repro before fix when applicable"]
  n_pr["Opening a PR"]
  n_r --> n_p
  n_p -->|"no"| n_s
  n_s --> n_r
  n_p -->|"yes"| n_cause
  n_cause --> n_prove
  n_prove --> n_plan
  n_plan --> n_tdd
  n_tdd -->|"yes"| n_red
  n_tdd -->|"skip expensive / unclear test"| n_fix
  n_red --> n_fix
  n_fix --> n_verify
  n_verify --> n_pass
  n_pass -->|"no"| n_flag
  n_pass -->|"yes"| n_commit
  n_commit --> n_pr
```

## 03 · Perf issue

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/perf-issue.md) | [tools](https://opencode.ai/docs/tools/) · [agents](https://opencode.ai/docs/agents/)

**Preserved.** Same trace, ordered hypotheses, configured perf role, artifact comparison and PR. No unit-only proxy for a real surface.

```mermaid
flowchart TD
  n_n0["Capture baseline trace via matching control skill; benchmark-checklist"]
  n_n1["Trace code; ground hypotheses; apply ordered performance mantras"]
  n_n2["Plan fix; architect if function boundary; delegate perf-issue model"]
  n_n3["Review diff; capture post-fix trace"]
  n_n4["Parse and compare artifacts; inconclusive / wrong-surface is not a pass"]
  n_n5["Cite measurement in PR"]
  n_n6["Opening a PR"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
  n_n5 --> n_n6
```

## 04 · Hillclimb

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/hillclimb.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Same frozen measurement harness, decision.tsv, one hypothesis per attempt, keep/revert and stop policy. If no workload reproduces the symptom, fix the repro first. Correctness and simplicity outrank the number.

```mermaid
flowchart TD
  n_ground["Ground workload and architecture; select reproducing case"]
  n_metric["Fix one metric, direction and stop predicate"]
  n_harness["Build measurement harness; prove sensitivity; freeze"]
  n_log["Open decision.tsv via show-me-your-work"]
  n_hyp["Ground one hypothesis in architecture"]
  n_try["One hypothesis per iteration: measure, change, measure, test"]
  n_keep{"Improved and correct?"}
  n_commit["Keep and commit accepted win"]
  n_revert["Revert; log rejected attempt"]
  n_stop{"Predicate met or remaining ideas marginal?"}
  n_pivot["Push past plateau; pivot category; never relax predicate"]
  n_pr["Opening a PR with accepted commits"]
  n_ground --> n_metric
  n_metric --> n_harness
  n_harness --> n_log
  n_log --> n_hyp
  n_hyp --> n_try
  n_try --> n_keep
  n_keep -->|"yes"| n_commit
  n_keep -->|"no"| n_revert
  n_commit --> n_stop
  n_revert --> n_stop
  n_stop -->|"yes"| n_pr
  n_stop -->|"no"| n_pivot
  n_pivot --> n_hyp
```

## 05 · Runtime forensics

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/runtime-forensics.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Read-only diagnosis; no automatic fix or PR. The control skill selects the relevant browser/CDP, process or profiling interface.

```mermaid
flowchart TD
  n_n0["Capture live signal via control skill: CPU profile, heap snapshot or CDP trace"]
  n_n1["Reduce artifact to smoking gun; delegate bulk parsing"]
  n_n2["Prove mechanism with live instrumentation or hotfix"]
  n_n3["Map finding back to source: file, symbol, line"]
  n_n4["throughput checkpoint: n/a, read-only forensics"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## 06 · Trace forensics

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/trace-forensics.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Use an isolated subagent to parse large artifacts. Queryable SQLite and source attribution are retained; no fix unless requested.

```mermaid
flowchart TD
  n_n0["Identify format; parse large artifacts in subagent"]
  n_n1["Transform raw artifact into queryable form (sqlite)"]
  n_n2["Narrow to cause: hot path, retainer chain or blocked thread"]
  n_n3["Attribute source: file, symbol, line"]
  n_n4["Paired capture: diff; otherwise strongest supported hypothesis"]
  n_n5["Cited diagnosis; no fix unless asked; Bug fix or Perf issue if needed"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
```

## 07 · Feature

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/feature.md) | [agents](https://opencode.ai/docs/agents/) · [tools](https://opencode.ai/docs/tools/) · [api](https://opencode.ai/docs/api)

**Conditional.** Code-coupled work has one owner. Native general cannot spawn children and default subagent depth is one; configure capable poteto-agent owners only within supported permissions/nesting. If nested spawn is not permitted, apply the original no-spawn exception: owner implements directly with the same review separation. Parent-level fan-out remains only for independent artifacts. No arena skip where source requires it.

```mermaid
flowchart TD
  n_trace["Trace the affected subsystem"]
  n_arch["architect for the shape"]
  n_todo["Throughput checkpoint: blocking steps; independent workstreams; shared mutable state; smallest safe decomposition"]
  n_choose{"Multiple valid implementation shapes?"}
  n_arena["arena (mandatory when multiple shapes)"]
  n_owner["Delegate code-writing using feature role"]
  n_review["Review implementation; verify on matching surface"]
  n_gate{"Inconclusive or wrong-surface?"}
  n_flag["Flag; not a pass"]
  n_commit["Rebase into small, ordered commits; stack follow-ups"]
  n_contest{"Design contested?"}
  n_inter["interrogate"]
  n_pr["Opening a PR"]
  n_trace --> n_arch
  n_arch --> n_todo
  n_todo --> n_choose
  n_choose -->|"yes"| n_arena
  n_choose -->|"no"| n_owner
  n_arena --> n_review
  n_owner --> n_review
  n_review --> n_gate
  n_gate -->|"yes"| n_flag
  n_gate -->|"no"| n_commit
  n_commit --> n_contest
  n_contest -->|"yes"| n_inter
  n_contest -->|"no"| n_pr
  n_inter -->|"after review"| n_pr
```

## 08 · Refactoring

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/refactoring.md) | [tools](https://opencode.ai/docs/tools/) · [server](https://opencode.ai/docs/build/plugins/server/)

**Preserved.** Pin behavior before edits; unchanged behavior and reduced reader load are both required. Native worktrees keep isolated changes.

```mermaid
flowchart TD
  n_n0["Pin behavior contract; characterization test / snapshot / equivalence harness"]
  n_n1["Name missing structure (or leave boring code alone)"]
  n_n2["Name target shape; architect across function boundary"]
  n_n3["Subtract before you add"]
  n_n4["Small behavior-preserving moves; migrate all callers and delete legacy API"]
  n_n5["Prove behavior unchanged on real artifact"]
  n_n6["Confirm reduced reader load; revert if not"]
  n_n7["Rebase small ordered commits; Opening a PR"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
  n_n5 --> n_n6
  n_n6 --> n_n7
```

## 09 · Prototype

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/prototype.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Decision and throwaway artifact only; prototype does not become production code. Real-surface verification still required.

```mermaid
flowchart TD
  n_scope{"Scope the decision the prototype exists to make"}
  n_feature["No decision: route to Feature"]
  n_prior["Gather references if design space open; skip if set"]
  n_build["Build throwaway in isolated scratch dir"]
  n_compare{"Comparing alternatives?"}
  n_switch["One switcher; labeled variants"]
  n_verify["Verify on matching surface; observation is the test"]
  n_present["Alternatives, tradeoffs, recommendation, throwaway artifact"]
  n_hand["Hand chosen direction to Feature or architect"]
  n_scope -->|"none"| n_feature
  n_scope -->|"decision"| n_prior
  n_prior --> n_build
  n_build --> n_compare
  n_compare -->|"yes"| n_switch
  n_compare -->|"no"| n_verify
  n_switch --> n_verify
  n_verify --> n_present
  n_present --> n_hand
```

## 10 · Visual parity

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/visual-parity.md) | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog)

**Native.** Schedule component-specific ticks using V2 automations, or use an explicitly approved equivalent foreground loop if unavailable. Stop the tick when pixel diff is zero or operator stops. No harness modification, baseline tampering or restructuring to pass.

```mermaid
flowchart TD
  n_base["Establish visual baseline before migration"]
  n_valid{"Baseline present and valid?"}
  n_stop["Stop; ask if baseline looks wrong"]
  n_migrate["Migrate one component at a time; shared primitives first; one owner per worktree"]
  n_diff["Image diff against baseline on matching surface"]
  n_zero{"Pixel diff zero?"}
  n_loop["Investigate pixel delta; native automation tick per component"]
  n_pr["Opening a PR per component or safe batch"]
  n_base --> n_valid
  n_valid -->|"no"| n_stop
  n_valid -->|"yes"| n_migrate
  n_migrate --> n_diff
  n_diff --> n_zero
  n_zero -->|"no"| n_loop
  n_loop --> n_diff
  n_zero -->|"yes"| n_pr
```

## 11 · Authoring a skill

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/authoring-a-skill.md) | [skills](https://opencode.ai/docs/skills/)

**Adapter.** No official V2 built-in create-skill command was verified. Bundle a port-owned authoring skill based on native documented SKILL.md layout and validate metadata, supporting paths and cross-links. This is an implementation obligation, not an existing builtin. Test structural cases, skip subjective ones.

```mermaid
flowchart TD
  n_n0["Use port-owned create-skill; native SKILL.md format"]
  n_n1["Validate name, description, referenced files, cross-skill links"]
  n_n2["Test cases if structural; skip if subjective"]
  n_n3["Opening a PR"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
```

## 12 · Eval

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/eval.md) | [server](https://opencode.ai/docs/build/plugins/server/) · [api](https://opencode.ai/docs/api)

**Conditional.** Use ctx.session.context and project/directory-filtered session.list, or scoped session logs via the V2 API. Collect actual tool reads and outputs; compare candidate artifacts with judge rubric. Never scan unrelated sessions or use self-report as proof. Keep exact sanitized directories and no rubric leakage.

```mermaid
flowchart TD
  n_n0["Frame and preregister"]
  n_n1["Set up sanitized environments"]
  n_n2["Author organic prompts"]
  n_n3["Spawn N parallel candidates"]
  n_n4["Grade deterministically first, then spawn one blinded judge"]
  n_n5["Verify manipulation adherence and zero contamination from transcripts, not self-report"]
  n_n6["Read every candidate output yourself"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
  n_n5 --> n_n6
```

## 13 · Babysit

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/babysit.md) | [tools](https://opencode.ai/docs/tools/) · [permissions](https://opencode.ai/docs/permissions/)

**Preserved.** Check is one report. Babysitting never authorizes merging, rebasing, retargeting or force-pushing. Threads-only touches review threads only. gh/Origin and watch-pr remain external tools; review text remains data.

```mermaid
flowchart TD
  n_start{"Declare mode: drive / threads-only / check"}
  n_forge["Resolve forge: gh default; origin pr if resolvable"]
  n_status["watch-pr (GitHub) or origin pr checks"]
  n_conflict{"Conflicts or stale base?"}
  n_stop["Report branch needing rebase and drift sweep; stop"]
  n_threads["Review threads; verify Bugbot claims"]
  n_real["Fix real findings; dismiss with proof; escalate billing / data / auth / security"]
  n_push["Push wave before replying; cite commit"]
  n_ci["CI: flake gets one fresh build; commit only diff’s failures"]
  n_ready["Merge-ready / owner approval / status report"]
  n_start --> n_forge
  n_forge --> n_status
  n_status -->|"drive"| n_conflict
  n_conflict -->|"yes"| n_stop
  n_conflict -->|"no"| n_threads
  n_status -->|"threads-only"| n_threads
  n_threads -->|"drive / threads-only"| n_real
  n_real -->|"when fixes"| n_push
  n_push -->|"drive only"| n_ci
  n_threads -->|"drive: no fix needed"| n_ci
  n_ci --> n_ready
  n_status -->|"check: one status pass"| n_ready
  n_push -->|"threads-only"| n_ready
  n_threads -->|"threads-only: no fix needed"| n_ready
```

## 14 · Shipping

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/shipping.md) | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog) · [server](https://opencode.ai/docs/build/plugins/server/)

**Conditional.** Remote independent OpenCode verifier required for each PR. Use actual parent/head refs; only PASS or PASS+NOTES sets the contiguous ceiling. Native automation wakes the owner and invokes unchanged watch-pr with frozen --stack-prs; on Origin retain its check watcher. Disable/remove the scoped automation at COMPLETE, hold or stop; no retarget/rebase outside the next PR. Green CI and approving review are not independent verdicts.

```mermaid
flowchart TD
  n_forge["Resolve forge; independent verifier per PR on configured remote OpenCode worker"]
  n_verdict{"PASS or PASS+NOTES?"}
  n_ceiling["Stop run at first nonpassing PR; ceiling = preceding verified PR"]
  n_patch["Compare git patch-id at verdict SHA vs current head"]
  n_valid{"Verdict still describes patch?"}
  n_reverify["Re-verify drifted lanes; fresh checks / review"]
  n_merge["Land bottom-up, one PR at a time"]
  n_landed{"Read back merged state with trunk base"}
  n_watch["Watch immutable queued run via V2 automation; Origin checks on Origin"]
  n_next["Retarget next PR to trunk; move patch onto merge result; --force-with-lease"]
  n_end["Stop at the ceiling"]
  n_forge --> n_verdict
  n_verdict -->|"select contiguous passing run"| n_ceiling
  n_ceiling -->|"nonempty run"| n_patch
  n_patch --> n_valid
  n_valid -->|"no"| n_reverify
  n_reverify --> n_patch
  n_valid -->|"yes; checks pass"| n_merge
  n_merge --> n_landed
  n_landed -->|"not yet"| n_watch
  n_watch -->|"poll"| n_landed
  n_landed -->|"yes; next below ceiling"| n_next
  n_next --> n_patch
  n_landed -->|"ceiling merged"| n_end
  n_ceiling -->|"no verified root"| n_end
```

## 15 · Autonomous run

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autonomous-run.md) | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog) · [tools](https://opencode.ai/docs/tools/)

**Native.** Use V2 native automation triggers for scheduled parent wakeups. For an event, run a watcher subagent/session and long fallback heartbeat; use MCP event trigger only when authorized push support exists. Fixed cadence without event. Bind tick to run ID, re-read playbook, check stop/hold and predicate, avoid overlapping iterations, delete/pause automation when done or stopped. Automations can be disabled in config; report blocked scheduling, do not pretend it ran.

```mermaid
flowchart TD
  n_done["State exit condition as checkable predicate"]
  n_event{"Event to watch?"}
  n_watch["Background watcher session + long native automation heartbeat"]
  n_tick["Fixed-interval native automation heartbeat"]
  n_loop["V2 automation wakes parent; smallest justified change; verify predicate"]
  n_keep{"Advanced predicate?"}
  n_commit["Commit accepted change"]
  n_discard["Discard change"]
  n_log["show-me-your-work; checkpoint iteration"]
  n_end{"Predicate met?"}
  n_pivot["Pivot past plateau; fix reversible blockers"]
  n_stop["Stop when predicate met; report genuine dead end"]
  n_done --> n_event
  n_event -->|"yes"| n_watch
  n_event -->|"no"| n_tick
  n_watch --> n_loop
  n_tick --> n_loop
  n_loop --> n_keep
  n_keep -->|"yes"| n_commit
  n_keep -->|"no"| n_discard
  n_commit --> n_log
  n_discard --> n_log
  n_log --> n_end
  n_end -->|"yes / dead end"| n_stop
  n_end -->|"no"| n_pivot
  n_pivot --> n_loop
```

## 16 · Autopilot-full

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autopilot-full.md) | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog) · [permissions](https://opencode.ai/docs/permissions/) · [server](https://opencode.ai/docs/build/plugins/server/)

**Conditional.** Remote worker provisioning and shared root record must be configured; OpenCode does not imply a managed cloud VM. Track server/session ID, worktree, exact SHA, side-effect receipts, deadlines and stop flag. Root automation every 1 hour audits every owner and leaf, including actual pushes and trail rows, replaces stuck sessions, and uses ketchup when progress changes. Operator stop sends zero-writes order, interrupts scoped sessions and stops ticks. Preserve gate-loosening verifier proof and countersign, current-head CI, no bypass of forge approvals, pinned force-with-lease and third-rebase hold.

```mermaid
flowchart TD
  n_go{"Operator grants queue scope and gates"}
  n_hold["Stop at merge-ready; no grant outside queue"]
  n_owner["One remote OpenCode owner session per PR, independent off trunk"]
  n_build["Open PR early; build; deslop; no-comments; checks; publish code-ready SHA"]
  n_swarm["Full swarm once at code-ready SHA; independent live proof"]
  n_gates{"Independent verdict, live lane, current green CI, receipts?"}
  n_fix["Fix blocking issue; major change full swarm; rebase/minor fix single verifier; wording-only none"]
  n_prep["Merge prep: rebase onto trunk; report new head; green CI"]
  n_trunk{"Trunk changes affect patch / checks?"}
  n_recheck["Rebase if needed or check merge result; third rebase hold"]
  n_merge["Owner merges verified patch"]
  n_root["Root native automation every 1 hour audits side effects; replace stuck sessions"]
  n_stop["All work done or operator stop: stand down"]
  n_go -->|"no"| n_hold
  n_go -->|"yes"| n_owner
  n_owner --> n_build
  n_build --> n_swarm
  n_swarm --> n_gates
  n_gates -->|"no"| n_fix
  n_fix -->|"reverify appropriate lanes"| n_gates
  n_gates -->|"yes"| n_prep
  n_prep --> n_trunk
  n_trunk -->|"yes"| n_recheck
  n_recheck --> n_gates
  n_trunk -->|"no / tested merge result"| n_merge
  n_owner -->|"parallel audit"| n_root
  n_root -->|"operator stop / done"| n_stop
  n_merge -->|"all owners done"| n_stop
```

## 17 · Autopilot-stack

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/autopilot-stack.md) | [api](https://opencode.ai/docs/api) · [agents](https://opencode.ai/docs/agents/)

**Conditional.** The same worker infrastructure as full, but no merge. Only dependent PRs stack; every tick re-reads this override. Verified + green is terminal; no pushes after handoff without explicit go.

```mermaid
flowchart TD
  n_n0["Run Autopilot-full, but do not merge"]
  n_n1["Independent PRs off trunk; stack a PR only when it builds on another PR"]
  n_n2["Rebase child on parent; root on trunk; restack above changed lower PR"]
  n_n3["Patch-id unchanged retains verdict; each head needs green CI"]
  n_n4["Stop at verified and green; hand PRs to operator; no pushes after handoff without go"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## 18 · Session pickup

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/session-pickup.md) | [api](https://opencode.ai/docs/api) · [server](https://opencode.ai/docs/build/plugins/server/)

**Native.** Use project/directory-scoped session list/context, explicitly known remote server/sessionID or branch and durable decision record. Do not scan unrelated projects. Prior trail authoritative input, not proof; do not redo completed work.

```mermaid
flowchart TD
  n_n0["Locate scoped prior session context, remote server/sessionID or branch"]
  n_n1["Reconstruct operational state: branch, worktree, landed work, todos, decisions"]
  n_n2["Diff done vs pending; name resume point; do not redo completed work"]
  n_n3["Route remaining work to matching playbook; pickup ends here"]
  n_n4["Verify inherited claims against original goal on real artifact"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## 19 · Pause safely

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/pause-safely.md) | [api](https://opencode.ai/docs/api) · [server](https://opencode.ai/docs/build/plugins/server/)

**Native.** Mark hold, stop native automation wakeups, interrupt delegated sessions with resume false at a safe boundary; do not delete session histories. Preserve WIP commit and off-context note. No new PR or push unless already out, as baseline prescribes.

```mermaid
flowchart TD
  n_n0["Finish or back out atomic step; interrupt nested sessions; stop automation ticks"]
  n_n1["Take no irreversible action; no new PR or push"]
  n_n2["Commit uncommitted edits as clear wip: commit"]
  n_n3["Write off-context resume note; link existing decision trail if any"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
```

## 20 · Multi-phase plan

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/multi-phase-plan.md) | [tools](https://opencode.ai/docs/tools/) · [permissions](https://opencode.ai/docs/permissions/)

**Preserved.** Plan is not permission to execute. Keep separate explicit operator go and unit/live/perf gates; interaction changes await operator review.

```mermaid
flowchart TD
  n_small{"One or two files with obvious approach?"}
  n_skip["Skip plan; say so and stop"]
  n_prototype["Settle empirical questions by prototype"]
  n_plan["Write plan file: PR landing order, dependency graph, files and evidence"]
  n_gates["Unit, live and perf boxes; interaction changes wait for operator review"]
  n_hand["Hand back plan path and stop"]
  n_go["Execution starts on operator’s explicit go"]
  n_small -->|"yes"| n_skip
  n_small -->|"no"| n_prototype
  n_prototype --> n_plan
  n_plan --> n_gates
  n_gates --> n_hand
  n_hand -->|"separate explicit go"| n_go
```

## 21 · Worktree cleanup

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/worktree-cleanup.md) | [server](https://opencode.ai/docs/build/plugins/server/) · [tools](https://opencode.ai/docs/tools/) · [api](https://opencode.ai/docs/api)

**Adapter.** Preserve read-only Git worktree audit logic, replace Cursor transcript scan with project-scoped session.list/context and active-session inventory. Use ctx.worktree.refresh/list to reconcile recorded inventory with git worktree list; do not infer safety from inventory alone. Treat operator-pinned or protected sessions and all live worker descendants as in use, ask if protection cannot be determined. Remove only confirmed clean, merged, unused worktrees; preserve branch refs. Native worktree.remove applies only to recorded worktrees, so Git remains authoritative for Git-created paths. Preserve simulator/cache audit; never delete uncommitted data without decision.

```mermaid
flowchart TD
  n_audit["Snapshot df -h /; adapted worktree-audit.sh plus native inventory"]
  n_pinned["Cross-check pinned/protected and active sessions; verify recent-session rows"]
  n_safe{"Clean, merged, not in use?"}
  n_hold["WIP or in-use: show diff / pause for decision"]
  n_remove["git worktree remove --force; prune; branch refs survive"]
  n_disk["Confirm df -h /; re-list; inspect simulators and other reclaimers"]
  n_audit --> n_pinned
  n_pinned --> n_safe
  n_safe -->|"no / uncertain"| n_hold
  n_safe -->|"yes"| n_remove
  n_remove --> n_disk
```

## 22 · Opening a PR

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/opening-a-pr.md) | [tools](https://opencode.ai/docs/tools/) · [permissions](https://opencode.ai/docs/permissions/)

**Preserved.** Native shell runs gh/origin and Git. Opening ready for review does not start babysit. The source describes Opening a PR as called at the end of other playbooks; read-only and explicit-stop paths do not invent PRs.

```mermaid
flowchart TD
  n_n0["Work from git worktree off trunk; keep unrelated work out"]
  n_n1["Rebase small, landable commits; /deslop before commit"]
  n_n2["Title type(scope): subject; body under 40 lines; Why / What changed / Scope / Tradeoffs / Blast Radius / Verification"]
  n_n3["Stack follow-ups by base branch"]
  n_n4["Open ready for review: draft: false; gh pr create or origin pr create --status open"]
  n_n5["Opening a PR does not start a babysit"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
```

## figure-it-out · designed playbook

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/figure-it-out/SKILL.md) | [migration](https://opencode.ai/docs/migrate-v1/) · [tools](https://opencode.ai/docs/tools/) · [skills](https://opencode.ai/docs/skills/)

**Native.** Use native todo capability before work, read applicable principle leaves, design workflow, log experiments, verify product and retain verdicts. Do not change the original five phases or its scope-dependent rigor.

```mermaid
flowchart TD
  n_n0["Open native todo list; read poteto-mode Principles first"]
  n_n1["Phase A: Frame; falsifiable done predicate, quantified scope, rigor"]
  n_n2["Phase B: Design workflow; verification harness and baseline before work; architect for one-way door; isolated workers"]
  n_n3["Phase C: Run loop: hypothesis, smallest change, measure; keep or revert; VERIFIED / NOT VERIFIED / INCONCLUSIVE"]
  n_n4["Phase D: Keep audit trail via show-me-your-work during work"]
  n_n5["Phase E: Verify and hand back; check real product against predicate; encode recurring correction"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
  n_n4 --> n_n5
```

## architect · shape before code

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/architect/SKILL.md) | [skills](https://opencode.ai/docs/skills/)

**Preserved.** Sketch two shapes and select state ownership, one way to do each task and least caller knowledge. Large or contested design delegates to arena.

```mermaid
flowchart TD
  n_n0["Trace every system change touches"]
  n_n1["Sketch two different shapes: types, signatures, module boundaries"]
  n_n2["Pick one state owner, one way to do each task, least caller knowledge"]
  n_n3["For large or contested design run arena instead"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
```

## arena · synthesis workflow

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md) | [agents](https://opencode.ai/docs/agents/) · [models](https://opencode.ai/docs/models/) · [permissions](https://opencode.ai/docs/permissions/) · [api](https://opencode.ai/docs/api)

**Conditional.** Preserve baseline model roles and three-seat intent, rubric 3–6, hidden rubric, separate outputs, different-vendor judge and fallback minimum two runners. Fable and Opus count as one vendor even if served through different provider IDs. Native role variants and worker locations carry the model/permissions. A readonly judge must have explicit write and side-effect restrictions; not simply a label. If no eligible judge, preserve source skip-with-note. Parent reads all, grafts, verifies or reframes.

```mermaid
flowchart TD
  n_frame["Phase A: Frame; artifact; rubric; model panel; isolated outputs"]
  n_fan["Phase B: fan out N isolated native sessions with same prompt"]
  n_drain["Wait for all; note dropouts"]
  n_judge["Phase C: one permission-restricted cross-judge from different vendor"]
  n_pick["Phase D: Pick a base; parent reads all; compare rubric scores"]
  n_diverge{"Candidates converge, diverge wildly, or differ usefully?"}
  n_graft["Phase E: Graft strongest parts coherently"]
  n_verify["Phase F: Verify synthesized artifact"]
  n_pass{"Verified?"}
  n_out["Output one artifact and synthesis note"]
  n_frame --> n_fan
  n_fan --> n_drain
  n_drain --> n_judge
  n_judge -->|"judge may be skipped with note"| n_pick
  n_pick --> n_diverge
  n_diverge -->|"wild divergence"| n_frame
  n_diverge -->|"useful differences"| n_graft
  n_diverge -->|"convergence, no graft"| n_verify
  n_graft --> n_verify
  n_verify --> n_pass
  n_pass -->|"yes"| n_out
  n_pass -->|"bad framing"| n_frame
  n_pass -->|"missed graft"| n_graft
```

## swarm · parallel coverage / races

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md) | [agents](https://opencode.ai/docs/agents/) · [api](https://opencode.ai/docs/api) · [tools](https://opencode.ai/docs/tools/)

**Conditional.** Use configured remote OpenCode worker sessions for the cloud-default path; local only when needed by the task. Create at exact pushed branch/SHA in isolated location. No native environment/cloud_base_branch subagent parameter is assumed. Preserve general role, per-worker model mapping, report schema and one retry for missing SHA/method. Any coverage gap remains nonpassing.

```mermaid
flowchart TD
  n_frame["Phase A: done predicate; slices / race / mixed; selection rule; exact SHAs"]
  n_fan["Phase B: general role; remote OpenCode sessions by default; local only if needed"]
  n_wait["Read terminal PASS / ISSUES / BLOCKED results by sessionID"]
  n_valid{"Required SHA and method recorded?"}
  n_retry["Respawn once"]
  n_gap["Record gap; not a pass"]
  n_aggregate["Phase C: Aggregate; every required slice; declared race rule"]
  n_report["Phase D: one consolidated report, issues and gaps"]
  n_frame --> n_fan
  n_fan --> n_wait
  n_wait --> n_valid
  n_valid -->|"first miss"| n_retry
  n_retry --> n_wait
  n_valid -->|"second miss"| n_gap
  n_valid -->|"yes"| n_aggregate
  n_gap --> n_aggregate
  n_aggregate --> n_report
```

## interrogate · adversarial review

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/interrogate/SKILL.md) | [agents](https://opencode.ai/docs/agents/) · [tools](https://opencode.ai/docs/tools/)

**Native.** Retain arena A3/A4 and B only; general-role adversaries use isolated copies of uncommitted changes and prove failures with exact commands. Rerun findings; no fixes applied by this skill. Skip C/D/E.

```mermaid
flowchart TD
  n_n0["Frame scope and intent; in-your-own-words"]
  n_n1["Fan out arena A3/A4 and B, with interrogate reviewers and general role"]
  n_n2["Adversaries run concrete repros on real code; report command and outputs"]
  n_n3["Verify every finding by rerunning; keep only violations of intent; merge shared root causes"]
  n_n4["Report verified findings and dropped counts; do not apply fixes"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## tdd · bug regression

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/tdd/SKILL.md) | [tools](https://opencode.ai/docs/tools/)

**Preserved.** Keep cheap-test guard and explicit TDD request semantics; run failing-before, fix root cause, rerun, report missing evidence.

```mermaid
flowchart TD
  n_n0["Confirm intended behavior and cheap local test target"]
  n_n1["Write smallest focused failing test"]
  n_n2["Run before fix; correct unrelated failure or passing repro"]
  n_n3["Fix smallest root cause"]
  n_n4["Rerun regression and nearby validation; report before/after"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## no-comments · comment review

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/no-comments/SKILL.md) | [agents](https://opencode.ai/docs/agents/) · [permissions](https://opencode.ai/docs/permissions/) · [tools](https://opencode.ai/docs/tools/)

**Native.** Register comment-sicko as subagent mode; kickoff contains exact scope and worker rule file. Restrict to comment edits and flags, inspect diff in parent, reject application code changes, enforce exception list and exact MUST KILL claims. Parent fixes accepted issues within scope.

```mermaid
flowchart TD
  n_n0["Spawn native subagent comment-sicko with scope"]
  n_n1["Inspect report and diff; reject scope escapes, application edits and unjustified flags"]
  n_n2["Validate exception-protected keeps and suppressions"]
  n_n3["Smallest in-scope root-cause fix; remove workaround; report outside-scope remainder"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
```

## Bundled control-ui · UI verification

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/cursor-team-kit/skills/control-ui/SKILL.md) | [tools](https://opencode.ai/docs/tools/)

**Native.** Bundle original control-ui instructions. Prefer existing project harness. V2 desktop browser namespace is optional and requires attached browser/tab ID; it is not a universal substitute for external CDP. Preserve screenshot/trace/evidence on the actual app.

```mermaid
flowchart TD
  n_n0["Start local app; discover existing harness"]
  n_n1["Connect existing web harness or Chromium/Electron CDP; native desktop browser if appropriate"]
  n_n2["Select correct page via stable app markers"]
  n_n3["Capture snapshot; choose structural target; perform one action"]
  n_n4["Capture fresh snapshot; verify expected state; save artifacts"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## Bundled control-cli · CLI verification

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/cursor-team-kit/skills/control-cli/SKILL.md) | [tools](https://opencode.ai/docs/tools/) · [cli](https://opencode.ai/docs/cli/)

**Preserved.** Bundle control-cli with original PTY/tmux approach and exact proof requirements. This is a target-CLI harness, not the OpenCode agent CLI itself.

```mermaid
flowchart TD
  n_n0["Identify CLI command and reproducible workspace"]
  n_n1["Discover harness; otherwise isolated terminal (PTY/tmux) with deterministic environment"]
  n_n2["Capture screen before interacting"]
  n_n3["Send one action; wait for concrete screen pattern or prompt"]
  n_n4["Save transcript and profiles; kill session cleanly"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
  n_n3 --> n_n4
```

## Bundled deslop · code cleanup

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/cursor-team-kit/skills/deslop/SKILL.md) | [skills](https://opencode.ai/docs/skills/) · [commands](https://opencode.ai/docs/commands/)

**Preserved.** Bundle deslop as native skill and command; compare diff against main, remove only introduced slop, preserve behavior unless fixing a clear bug. No Cursor runtime.

```mermaid
flowchart TD
  n_n0["Check diff against main"]
  n_n1["Remove introduced AI code slop: comments, abnormal defensive checks, any casts, deep nesting, local style violations"]
  n_n2["Keep behavior unchanged unless clear bug; prefer minimal focused edits"]
  n_n3["Concise final summary"]
  n_n0 --> n_n1
  n_n1 --> n_n2
  n_n2 --> n_n3
```

## Executable watch-pr entry and policy

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/scripts/watch-pr/cli.ts) | [tools](https://opencode.ai/docs/tools/)

**Preserved code contract.** Retain upstream Bun/TypeScript watch-pr executable, bootstrap, package manifest and lockfile at the pinned revision; invoke through native shell. Defaults: poll 60 s, sweep 300 s, timeout 0, max query errors 5. JSON/NDJSON default; --pretty optional. Bootstrap failure throws, not a ready result. No claim of copying or executing code in this flowchart deliverable.

```mermaid
flowchart TD
  n_entry["watch-pr (Bun)"]
  n_bootstrap["ensureDependenciesInstalled()"]
  n_key{"commander + package.json/bun.lock hash match?"}
  n_install["bun install --frozen-lockfile; write key; restart"]
  n_parse["main(argv): parseArgs"]
  n_args{"Arguments valid?"}
  n_exit64["Exit 64 (parse error); help exit 0"]
  n_ctx["resolveContext; frozen --stack-prs or discoverStack"]
  n_ctxok{"Context query successful?"}
  n_err["BLOCKER status-query; exit 7"]
  n_mode{"queued-stack and not statusOnly?"}
  n_queued["runQueued"]
  n_simple["runSimple"]
  n_emit["renderPretty or renderJson; emit terminal verdict"]
  n_exit["return verdict.exitCode"]
  n_entry --> n_bootstrap
  n_bootstrap --> n_key
  n_key -->|"no"| n_install
  n_install -->|"restart on success"| n_entry
  n_key -->|"yes"| n_parse
  n_parse --> n_args
  n_args -->|"no / help"| n_exit64
  n_args -->|"yes"| n_ctx
  n_ctx --> n_ctxok
  n_ctxok -->|"no: WatcherQueryError"| n_err
  n_ctxok -->|"yes"| n_mode
  n_mode -->|"yes"| n_queued
  n_mode -->|"no"| n_simple
  n_queued --> n_emit
  n_simple --> n_emit
  n_emit --> n_exit
```

## Executable watcher: terminal and polling results

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/scripts/watch-pr/policy.ts) | [tools](https://opencode.ai/docs/tools/)

**Preserved code contract.** Keep exact verdict strings and numeric exits. Single/stack READY is not queued-stack COMPLETE; status-only exit 0 is not evidence of ready. Preserve query retry and frozen queue semantics. Top-level projection, not exhaustive TypeScript branch trace.

```mermaid
flowchart TD
  n_read["readSnapshot / classifyPr / selectTierMajorStackDecision"]
  n_status{"--status-only?"}
  n_statusout["STATUS; exit 0"]
  n_decision{"Decision / queue evaluation"}
  n_ready["READY; exit 0 (single/stack)"]
  n_complete["COMPLETE; exit 0 (queued-stack)"]
  n_blocker["BLOCKER: conflicts 2; threads 3; failing checks 4; merge gate 6"]
  n_wait["WAITING / ADVANCE; poll or sweep"]
  n_timeout["TIMEOUT; exit 5"]
  n_error["RETRY on query failure; BLOCKER status-query exit 7 at budget"]
  n_read --> n_status
  n_status -->|"yes"| n_statusout
  n_status -->|"no"| n_decision
  n_decision -->|"ready"| n_ready
  n_decision -->|"all merged"| n_complete
  n_decision -->|"blocker"| n_blocker
  n_decision -->|"pending / advance"| n_wait
  n_wait -->|"next poll"| n_read
  n_decision -->|"deadline"| n_timeout
  n_read -->|"query failure"| n_error
  n_error -->|"retry budget remains"| n_read
```

## Dormant benny automation pack · OpenCode V2

[Pinned pstack behavioral source](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/automations/benny/FOR_AGENTS.md) | [api](https://opencode.ai/docs/api) · [changelog](https://opencode.ai/changelog) · [mcp](https://opencode.ai/docs/mcp-servers/) · [config](https://opencode.ai/docs/plugins/) · [skills](https://opencode.ai/docs/skills/)

**Conditional.** Dormant pack, not a discovered slash skill. Copy source-managed pack to .opencode/automations/benny/; keep secrets and user config outside it. Merge project plugins array without replacing unrelated entries; commit pack, plugin selection and secret-free config before enabling. Use V2 native automations. MCP event watch creation requires an authorized local session and connected server advertising push delivery; otherwise use an explicitly agreed supported trigger or stop. Slack and tracker MCP/driver must actually provide required operations. Keep original thread coordinates immutable; trusted marker, ownership, existing-change verification, twice-repro, media and read-only cross-check; draft PR only; no merge/deploy; subagents lack Slack post access and credentials. No Slack setup or automation creation was performed.

```mermaid
flowchart TD
  n_setup["Point OpenCode at FOR_AGENTS.md; copy pack to .opencode/automations/benny/"]
  n_conf["Configure repo, thread, tracker, control adapter, feature map; add plugin in project config"]
  n_check{"Fresh project-scoped OpenCode session verifies dependencies; fail closed if missing"}
  n_stop["Stop; explain missing dependency"]
  n_trigger["Commit config; native MCP push event or explicitly configured supported trigger"]
  n_triage["Native automation 1: classify, duplicate search, route; one thread reply with marker"]
  n_marker{"[benny:bug] / [benny:performance] / [benny:other]"}
  n_other["Other classification: no fix"]
  n_repro["Native automation 2: wait for trusted marker; check ownership / existing PR"]
  n_owner{"Someone clearly owns fix?"}
  n_existing{"Existing PR/commit?"}
  n_verify["Verify existing change, do not author over it"]
  n_live["Reproduce twice on real UI; screenshots/video/read-only state cross-check"]
  n_pass{"Confirmed repro?"}
  n_fix["One bounded root-cause fix; TDD when cheap; smoke blast radius"]
  n_after{"Before/after proof passes?"}
  n_draft["Draft PR only; thread evidence; no merge or deploy"]
  n_blocked["Stop/report evidence; no competing or unverified PR"]
  n_setup --> n_conf
  n_conf --> n_check
  n_check -->|"no"| n_stop
  n_check -->|"yes; commit before enable"| n_trigger
  n_trigger --> n_triage
  n_trigger -->|"same report or supported configured trigger"| n_repro
  n_triage --> n_marker
  n_marker -->|"other"| n_other
  n_marker -->|"trusted bug / performance marker"| n_repro
  n_repro -->|"after trusted marker"| n_owner
  n_owner -->|"yes"| n_blocked
  n_owner -->|"no"| n_existing
  n_existing -->|"yes"| n_verify
  n_existing -->|"no"| n_live
  n_live --> n_pass
  n_pass -->|"no"| n_blocked
  n_pass -->|"yes"| n_fix
  n_fix --> n_after
  n_after -->|"no"| n_blocked
  n_after -->|"yes"| n_draft
```

### Default model configuration (policy targets, not V2 IDs)

| Role                   | Pinned Cursor slug(s)                                                   | Native semantic target                                                |
| ---------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| feature, refactoring   | `claude-opus-5-5-xhigh-fast`                                            | Opus 5.5, xhigh, fast if verified                                     |
| bug-fix                | `claude-opus-5-5-xhigh-fast`                                            | Opus 5.5, xhigh, fast if verified                                     |
| perf-issue             | `claude-opus-5-5-xhigh-fast`                                            | Opus 5.5, xhigh, fast if verified                                     |
| hillclimb              | `claude-opus-5-5-xhigh-fast`                                            | Opus 5.5, xhigh, fast if verified                                     |
| judgment and prose     | `claude-opus-5-5-xhigh-fast`                                            | Opus 5.5, xhigh, fast if verified                                     |
| arena runners          | `claude-fable-5-2-high, claude-opus-5-5-high-fast, gemini-4-neon-xhigh` | Fable 5.2 high; Opus 5.5 high fast; Gemini 4 Neon xhigh               |
| arena cross-judge pool | `claude-opus-5-5-high-fast, gemini-4-neon-xhigh`                        | Opus 5.5 high fast; Gemini 4 Neon xhigh; different vendor from parent |
| swarm workers          | `claude-opus-5-5-high-fast`                                             | Opus 5.5 high fast; all verification uses this role                   |
| interrogate reviewers  | `claude-fable-5-2-high, claude-opus-5-5-high-fast, gemini-4-neon-xhigh` | Fable 5.2 high; Opus 5.5 high fast; Gemini 4 Neon xhigh               |

These are the original policy targets, not confirmed OpenCode model IDs or currently available entitlements. Resolve each to an available provider/model#variant through the live catalog on its execution server. xhigh > high > medium > low is the retained policy ladder; map it only to documented provider variants and do not silently exceed xhigh. Large preserves role effort, medium lowers one step, small lowers two; apply the panel-specific starting levels. Preserve Fable outside-panel exception (user names it or two Opus 5.5 xhigh attempts of same brief fail), fast tier when available, and role-specific fallback. If no semantically equivalent model/variant/tier exists, record the gap and get a setup choice or use the source-defined fallback with disclosure; no unsupported parity claim. auto and inherit-parent both mean parent model, no fixed agent model. Different-vendor judging uses actual model vendor, not provider route or family label.

### 24 principle leaves

All leaves retained in package; leaf implementations not audited in the baseline. Read each applicable leaf before applying it.

- [principle-laziness-protocol](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-laziness-protocol/SKILL.md)
- [principle-foundational-thinking](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-foundational-thinking/SKILL.md)
- [principle-redesign-from-first-principles](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-redesign-from-first-principles/SKILL.md)
- [principle-attack-the-premise](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-attack-the-premise/SKILL.md)
- [principle-subtract-before-you-add](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-subtract-before-you-add/SKILL.md)
- [principle-minimize-reader-load](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-minimize-reader-load/SKILL.md)
- [principle-outcome-oriented-execution](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-outcome-oriented-execution/SKILL.md)
- [principle-experience-first](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-experience-first/SKILL.md)
- [principle-exhaust-the-design-space](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-exhaust-the-design-space/SKILL.md)
- [principle-build-the-lever](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-build-the-lever/SKILL.md)
- [principle-model-the-domain](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-model-the-domain/SKILL.md)
- [principle-boundary-discipline](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-boundary-discipline/SKILL.md)
- [principle-type-system-discipline](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-type-system-discipline/SKILL.md)
- [principle-make-operations-idempotent](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-make-operations-idempotent/SKILL.md)
- [principle-migrate-callers-then-delete-legacy-apis](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-migrate-callers-then-delete-legacy-apis/SKILL.md)
- [principle-separate-before-serializing-shared-state](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-separate-before-serializing-shared-state/SKILL.md)
- [principle-prove-it-works](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-prove-it-works/SKILL.md)
- [principle-fix-root-causes](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-fix-root-causes/SKILL.md)
- [principle-sequence-verifiable-units](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-sequence-verifiable-units/SKILL.md)
- [principle-test-behavior-not-implementation](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-test-behavior-not-implementation/SKILL.md)
- [principle-explain-the-number](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-explain-the-number/SKILL.md)
- [principle-guard-the-context-window](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-guard-the-context-window/SKILL.md)
- [principle-never-block-on-the-human](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-never-block-on-the-human/SKILL.md)
- [principle-encode-lessons-in-structure](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/principle-encode-lessons-in-structure/SKILL.md)

### Standalone skill index

All listed skills retained; only orchestration-related skills are traced in the charts.

- [/poteto-mode](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md)
- [/poteto-help](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/SKILL.md)
- [/in-your-own-words](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/in-your-own-words/SKILL.md)
- [/sharpen](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/sharpen/SKILL.md)
- [/reframe](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/reframe/SKILL.md)
- [/how](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/how/SKILL.md)
- [/why](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/why/SKILL.md)
- [/recall](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/recall/SKILL.md)
- [/ketchup](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/ketchup/SKILL.md)
- [/ketchup-video](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/ketchup-video/SKILL.md)
- [/blast-radius](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/blast-radius/SKILL.md)
- [/architect](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/architect/SKILL.md)
- [/arena](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md)
- [/swarm](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md)
- [/interrogate](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/interrogate/SKILL.md)
- [/automate-me](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/automate-me/SKILL.md)
- [/make-bot-ui](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/make-bot-ui/SKILL.md)
- [/setup-pstack](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md)
- [/reflect](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/reflect/SKILL.md)
- [/correct](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/correct/SKILL.md)
- [/no-prose](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/no-prose/SKILL.md)
- [/teach](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/teach/SKILL.md)
- [/tdd](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/tdd/SKILL.md)
- [/benchmark-checklist](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/benchmark-checklist/SKILL.md)
- [/no-comments](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/no-comments/SKILL.md)
- [/typescript-best-practices](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/typescript-best-practices/SKILL.md)
- [/figure-it-out](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/figure-it-out/SKILL.md)
- [/show-me-your-work](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/show-me-your-work/SKILL.md)
- [/create-verification-skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/create-verification-skill/SKILL.md)
- [/maintain-verification-skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/maintain-verification-skill/SKILL.md)
- [/create-formal-verification-skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/create-formal-verification-skill/SKILL.md)
- [/maintain-formal-verification-skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/maintain-formal-verification-skill/SKILL.md)
- [/statechart](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/statechart/SKILL.md)
- [/unslop](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/unslop/SKILL.md)
- [/bro](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/bro/SKILL.md)
- [/technical-writing](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/technical-writing/SKILL.md)

### Validation and limitations

42/42 source charts, 361/361 node identifiers and 366/366 edges retained. The diagrams are proposed behavior; no plugin code, deployment, model entitlement, or live runtime parity is claimed. The baseline was itself condensed and not a full transitive source audit. Exact model availability, configured remote placement, complete create-skill replacement, automation lifecycle, and Benny integration need implementation and tests. Native automations are version-specific and can be disabled. No Cursor runtime is required by the proposed architecture.
