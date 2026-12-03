---
name: setup-benny
description: Configure Benny and prepare its triage and repro automations. Use when installing Benny or changing its Slack, tracker, repository, routing, control, model, or budget settings.
disable-model-invocation: true
---

# Set up Benny

Benny ships as a dormant automation pack inside pstack. The pstack plugin registers only pstack's normal skills; this file and the two operational files are not skills or slash commands.

The human enters setup by pointing OpenCode at the pack's `FOR_AGENTS.md`. The bootstrap flow copies the whole pack into the target repository, then reads this file directly at `.opencode/automations/benny/skills/setup-benny/SKILL.md`.

Benny needs external configuration and two live OpenCode automations, which run only while an OpenCode server is up.

Do not create or update an automation until the user explicitly asks. Never put a secret value in plugin files, prompts, or committed configuration.

## 1. Copy the pack and enable shared pstack skills

Do this before asking for Benny configuration and before creating any automation.

Ask which repository will run the automations. The source pack is the directory containing `FOR_AGENTS.md`. The destination is `<target-repository>/.opencode/automations/benny/`.

Merge the entire source pack into the destination:

1. Create the destination when it is absent.
2. Copy every source file to the same relative path.
3. Preserve destination-only files. Never delete unrelated files during install or refresh.
4. Keep user-owned configuration, feature maps, and routing maps outside the destination. Never overwrite them.
5. When an existing source-managed file differs, inspect the diff and merge without discarding local edits. If ownership is ambiguous, stop and ask before replacing it.
6. Verify that the destination contains `FOR_AGENTS.md`, `check-verdict.ts`, this setup file, both operational files, their references, and the templates.

If this file is already being read from the target destination, treat the copy as complete and run the same verification before continuing.

Add pstack to the target repository's project config: `opencode.jsonc`, or an existing `opencode.json` or `.opencode/opencode.jsonc`. If none exists, create `opencode.jsonc`.

Merge this entry into the existing JSON or JSONC:

```jsonc
{
	"plugins": ["./plugins/pstack"]
}
```

The plugin entry is a local package path, relative to the project config: replace `./plugins/pstack` with the path where the pstack package lives in the target repository. Preserve every unrelated top-level setting and every other plugin entry. If `plugins` already lists the pstack package, leave it. Preserve comments and valid JSONC syntax when the file uses JSONC. Validate the file after editing it.

Verify from the target project's own scope, not this session: `opencode api config.get --param 'location[directory]=<target>'` must show the target's project document loading the pstack package path, and `opencode api skill.list --param 'location[directory]=<target>'` must list these shared pstack skills (a location's first read can return an empty list while it loads, so read it again before you treat a skill as missing):

- `why`
- `tdd`
- `unslop`
- `principle-separate-before-serializing-shared-state`
- `principle-minimize-reader-load`
- `principle-guard-the-context-window`
- `principle-sequence-verifiable-units`
- `principle-fix-root-causes`
- `principle-prove-it-works`

Do not count a skill loaded from the current session or a user-scoped plugin. The check must show that a fresh agent in the target repository receives pstack through project settings.

If project-scoped plugin installation is unavailable or any shared dependency does not resolve, stop and explain the failure.

The Benny files are read directly from `.opencode/automations/benny/`. Do not add that directory to a skill root or expect its `SKILL.md` files to appear in the skill list.

Tell the user that `opencode.jsonc`, `.opencode/automations/benny/`, and any referenced secret-free configuration must be committed before either automation is created. Do not commit them unless the user asks.

Once this check passes, live automation prompts may read the committed operational files by their stable repository-relative paths. They must not embed a plugin cache path or copy the file contents.

## 2. Adapt the configuration

Open these copied examples:

- `../../templates/configuration.example.yaml`
- `../reproduce-and-fix-issues/references/feature-map.example.md`

Create user-owned copies outside `.opencode/automations/benny/`. These are configuration files, not pack files. Example locations:

- Project config, such as `.opencode/benny/configuration.yaml`
- Project feature map, such as `.opencode/benny/feature-map.md`
- Project routing map, such as `.opencode/benny/routing.md`
- User config, such as `~/.config/benny/configuration.yaml`
- User feature map, such as `~/.config/benny/feature-map.md`

Fill one feature-map section for every user-facing feature the automation may reproduce. Keep it at the user point of view. Do not freeze implementation details or current code paths in the map.

Do not edit the copied examples. Pack refreshes may update source-managed files after conflict review, but they must never touch the user-owned copies.

Prefer committed, secret-free files in the target repository when a fresh automation checkout must read them. Otherwise paraphrase the required values into the live prompt. Reference a repository file only after `git` confirms that the file is committed in the repository where the automation runs.

Use stable repository-relative paths for committed pack and configuration files. Never reference the plugin source directory or a plugin cache path from a live automation.

## 3. Fill the required choices

Ask for or confirm:

- Source Slack channel ID
- Optional operations or status channel ID
- Repository URL and default branch
- Triage identity or Slack user ID
- Issue tracker type, team, project, labels, and intake status
- Tracker adapter skill or MCP actions
- Optional routing map path
- Required control skill name
- Required user-facing feature-map path
- Status emoji strings
- Pull request URL format
- Polling and effort budgets
- OpenCode model reference (`provider/model#variant`) for triage, repro, code work, and media review

Use only OpenCode model references (`provider/model#variant`) that `pstack_models` (`detect`) or `opencode models` lists. Do not guess a reference and do not carry over a private default.

The source channel, triage identity, repository, tracker adapter, control skill, and feature map must be explicit. Fail setup if any required value stays ambiguous.

Use pstack's `unslop` skill on the final automation names, descriptions, and prompt shims before saving them.

## 4. Check integration capabilities

The triage automation needs:

- Read access to the configured source Slack channel and its threads
- Thread-reply access in that channel
- Attachment metadata and file download access when reports include media
- Search, read, create, and update access through the configured issue-tracker adapter

The repro automation needs:

- Read access to the source thread
- Thread-reply access in the source channel
- Optional post and edit access in the configured operations channel
- Repository read and history access
- A pull request action that can open a draft pull request
- The configured control-adapter skill

Prefer the configured Slack MCP server's tools for reads and posts. The optional `BENNY_SLACK_BOT_TOKEN` may fill a narrow gap such as editing one operations status message or downloading an attachment. Store the value in a secret manager or environment, not in YAML.

Do not use undocumented integration endpoints. In the fresh project session, verify that Bun can run the committed `check-verdict.ts` and that the Slack read action returns the original root and reply timestamps, author IDs and deletion state. An adapter may normalize these from the authenticated Slack response; it must not infer them from message text. If the gate cannot interpret the data, stop. Confirm that delegated workers cannot access Slack write tools or Slack credentials in their execution environment; if that boundary cannot be enforced, do not delegate.

## 5. Prepare the routing map

If the user wants reroutes or owner pings:

1. Copy `../triage-issue-reports/references/routing.example.md` outside `.opencode/automations/benny/`.
2. Replace every placeholder with public or organization-local values.
3. Keep owner pings off by default.
4. Allow a ping only for a configured feature owner or a confirmed likely regression author.

If no routing map is configured, triage may classify a report but must not guess a destination or owner.

## 6. Verify the control adapter

Read `../reproduce-and-fix-issues/references/control-adapter.md` and the user's completed feature map.

Confirm that the named skill can:

- Bring up the target app
- Navigate every mapped feature through the real UI
- Exercise mapped states through declared adapter actions
- Inspect state without forcing the result
- Capture screenshots
- Start and stop a recording
- Clean up its processes and temporary data

If any capability is missing, leave the repro automation disabled. It must fail closed rather than claim a reproduction it did not perform.

## 7. Prepare the live automations

Ask whether this is first-time creation or configuration of existing automations.

Read `../../FOR_AGENTS.md` from the copied pack as the primary user-intent source for either path. Use it to understand the two triggers, tools, instructions, outcomes, and shared rules.

### First-time creation

Create one automation at a time.

For each automation:

1. Read the matching copied prompt template as secondary internal source material.
2. Turn `FOR_AGENTS.md`, the finished Benny configuration, and the template intent into a complete natural-language request.
3. Tell the live prompt to read and follow its exact committed operational file under `.opencode/automations/benny/`.
4. Use the stable repository-relative path, not a plugin source or cache path. Do not copy the operational file contents into the live prompt.
5. In the target project's fresh session, discover the Slack MCP server's push event for new top-level channel messages with Code Mode `tools.opencode.list_mcp_events`. If it advertises none, stop and tell the user that Benny cannot run on report events here. Use a different supported trigger only if the operator explicitly agrees to it.
6. Discover the Slack channel, the repository, and the connected integrations with their own tools and `git`.
7. Confirm with `git` that the copied pack and any referenced configuration files are committed in the same repository where the automation will run.
8. Show the user the complete automation (name, event trigger and its arguments, prompt, and target), obtain explicit approval, and ask readiness. OpenCode has no automation draft editor, so this review happens in chat.
9. Create it with native Code Mode `tools.automation.create` from this local session. Allow the server's native event-watch permission prompt; if the operator denies it, stop. Record the ID in the user-owned configuration and finish its checks before starting the next one.

Use this complete triage intent, filled from configuration, for the first automation:

- Name `benny-triage`.
- Read and follow `.opencode/automations/benny/skills/triage-issue-reports/SKILL.md` for every run.
- Trigger on each new top-level report in the configured source Slack channel.
- Read the triggering thread and reply only inside it.
- Use the configured issue-tracker integration.
- Classify, inspect evidence, trace cause, dedupe, and create only clear new bugs.
- End one thread-only verdict with the configured `[benny:bug]`, `[benny:performance]`, or `[benny:other]` marker and optional tracker URL.
- Never post a source-channel root message.

After the triage automation is created and checked, use this complete repro and fix intent:

- Name `benny-reproduce`.
- Read and follow `.opencode/automations/benny/skills/reproduce-and-fix-issues/SKILL.md` for every run.
- Trigger on the same new top-level reports in the configured source Slack channel.
- Use the configured repository and default branch.
- Read the source thread and reply only inside it.
- Include pull request creation and the configured tracker, control-adapter, and feature-map requirements. Paraphrase mapped user paths and states unless `git` confirms an eligible committed file in the same repository.
- Wait for a trusted triage marker before acting.
- Reproduce the exact symptom twice through the mapped real UI and capture evidence.
- Verify an existing fix without authoring over it.
- Attempt an optional bounded fix only after confirmed repro, then open a draft pull request when proof and checks pass.
- Never post a source-channel root message.

Do not skip any of the Slack, repository, integration, completeness, authentication, review, approval, or readiness checks above.

### Existing automations

List existing automations with native Code Mode `tools.automation.list`. OpenCode cannot edit an automation in place.

Finish configuration, routing, control-adapter, and feature-map validation. Then review this concise checklist with the user for each replacement.

For the existing triage automation, update:

- Name and description
- Direct instruction to read `.opencode/automations/benny/skills/triage-issue-reports/SKILL.md`
- New top-level Slack report trigger and source channel
- Slack thread read and reply capabilities
- Issue-tracker integration
- Paraphrased triage instructions, thread-only rule, and Benny verdict markers

For the existing repro automation, update:

- Name and description
- Direct instruction to read `.opencode/automations/benny/skills/reproduce-and-fix-issues/SKILL.md`
- Matching Slack trigger and source channel
- Repository and default branch
- Slack thread read and reply capabilities
- Pull request action
- Tracker, control-adapter, and feature-map requirements
- Paraphrased marker wait, evidence, verification, and bounded-fix instructions

With the user's approval, pause each existing automation (`tools.automation.pause`), create its corrected replacement with `tools.automation.create`, and delete the old one (`tools.automation.delete`) once the replacement passes step 8. Never leave two active.

### Creation boundary

Never call the automation HTTP API with a session ID, and never edit OpenCode's database. Create an automation only with native Code Mode `tools.automation.create` in a local session, after the user approved it, because an MCP event watch needs that session's authority.

OpenCode automations run as soon as they exist, so create each one against the test channel first. Point Benny at the real source channel, by replacing that automation, only after the thread-safety test passes.

## 8. Test thread safety

Use a test channel or a harmless test report.

Before testing, confirm that the target repository's `opencode.jsonc`, `.opencode/automations/benny/`, and every referenced secret-free configuration file are committed on the branch used by the automation checkout. Confirm that both live prompts point at their exact committed operational files. If any check fails, stop. Tell the user that the automation cannot be enabled yet.

Verify:

1. Triage stores the root `thread_ts` and posts exactly one verdict as a reply.
2. The verdict contains one configured marker.
3. Repro accepts the marker only from the configured triage identity.
4. Repro keeps the same immutable source coordinates.
5. No source-channel root message appears.
6. A delegated worker cannot use any Slack write action.
7. Missing coordinates, a deleted parent, or a failed preflight produces no post and no tracker issue.

Enable normal traffic only after all seven checks pass.
