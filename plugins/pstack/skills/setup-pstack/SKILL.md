---
name: setup-pstack
description: Configure which models pstack uses per role and at what reasoning budget. Detects your available models and writes the pstack role file that overrides the skill defaults. Use for /setup-pstack, "configure pstack models", "pstack budget", or changing pstack's model choices.
---

# Setup pstack

Write `pstack/models.json` under the directory returned by `opencode debug paths config`, the role file pstack applies to every run, that sets pstack's model per role.

**OpenCode V2 (Conditional):** The config path pstack/models.json under the directory returned by opencode debug paths config is a proposed plugin-owned file, not an OpenCode builtin. Preserve defaults revision 3, role names, budget and alias semantics. Discover real enabled provider/model references and variants; validate actual worker-location availability before dispatch. Do not use Cursor slugs as OpenCode IDs. A mapped fast tier must be documented and available; do not silently claim equivalence. Save the complete mapping atomically; reload role-agent definitions with ctx.agent.reload for future spawns; existing children retain their recorded model. Use native question only for setup choices or other explicit source exceptions.

## Steps

### 1. Detect available models

**Read ctx.model.list(); verify enabled provider/model#variant.** Call `pstack_models` with `detect`. It lists the server's enabled chat models as `provider/model` references, each with its variants and any fast speed model the catalog links to it. Use that catalog for references; listing a model or speed mode does not verify account access. A detected reference is one of those references with one of its variants, written `provider/model#variant`, and its variant is its effort token. `detect` also lists the OpenCode features pstack needs that are off, so tell the user about each one. If `todowrite` is missing, stop setup and ask the user to enable `experimental.todo: true`. Never write a real reference you have not confirmed is available. The aliases `inherit-parent` and `auto` are always valid even though they are not detected references.

**Detected any?** If **no**: **Ask user for available model references**, and have the user paste the references they have access to. If **yes**, go on to step 2.

### 2. Load current state

**Load role config; migrate recognized old defaults; drop retired roles.** The default role-to-model mapping is the rule shape shown in step 5 below. Its entries are policy targets that resolve against the live catalog to a detected `provider/model#variant`. If the role file already exists, read it with `pstack_models` (`read`, including a legacy Markdown role file when `pstack/models.json` does not yet exist) and treat its budget and its role values as the current choices. Otherwise start from those defaults. A line whose role is not in step 5, such as `hardest tasks`, `architect runners`, `reflect tooling`, or `why investigators`, is from a retired role. Drop it.

Older defaults put another Gemini model, then `gemini-4-neon-high`, in the panel seat. So in any rule, a `gemini-4-neon-high` entry, or a `gemini-4-*` entry other than `gemini-4-neon-*`, in a panel role (`arena runners`, `arena cross-judge pool`, `interrogate reviewers`) is an old default. Each one becomes `gemini-4-neon-xhigh`. A Gemini 4 Neon entry at any other level is the user's choice and stays. Tell the user which entries you replaced.

A role file without defaults revision 3 comes from an older setup. That setup wrote a line for every role, so some of its values are old defaults, not choices. Before step 3, replace these values:

- An `arena cross-judge pool` list of exactly one `claude-fable-*` entry, one `claude-opus-*` entry, and one `gemini-*` entry, in any order, takes the role's step 5 list. Fable and Opus are one vendor, so the Fable entry could judge only where the Opus entry also could.
- A `# budget: unlimited` line becomes `large`, because no role runs above `xhigh`.
- If the rule has no `# defaults: 2` line either, an old slug is one that matches `grok-*`. An old slug in `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, or `swarm workers` takes the role's step 5 default. In a panel role (`arena runners`, `arena cross-judge pool`, `interrogate reviewers`), a list of exactly one `claude-opus-*` entry and one old slug, in either order, takes the role's step 5 list. In any other list, each old slug becomes `claude-opus-5-5-high-fast`.

Every other value is the user's choice and stays, including an old slug in any other role and every `inherit-parent` or `auto` value. Tell the user which values you replaced.

### 3. Budget, map, and confirm

**(a) Ask for a budget: large / medium / small.** Use the native `question` tool for this setup choice. Offer these three options with these exact labels, and name the current budget when the rule records one. With no rule, say that `large` matches the skill defaults. They map to the target efforts **xhigh / high / medium**.

- `large — xhigh reasoning`
- `medium — high reasoning`
- `small — medium reasoning`

**(b) Apply budget; preserve custom families, lists and aliases.** Build the working table from the skill defaults, and on a re-run keep any role you changed by family, list, or alias (`inherit-parent`, `auto`). Families are the ones Phase A of the **arena** skill defines, so Fable is its own family. Each role has a target effort, which is its default's effort moved by the budget. `large` keeps it, `medium` lowers it one step, and `small` lowers it two steps, on the ladder `xhigh` > `high` > `medium` > `low`. No role runs above `xhigh`, and a target at the bottom of the ladder stays there. Most defaults are at `xhigh`, and each budget label names where those land. Set the effort of every real entry in the role, panel entries included, to the role's target. The effort token is a reference's `#variant`, and in a default policy target it is the last token, or the one before a trailing `fast`. If the result is not a detected reference, use the same family's detected `provider/model#variant` with the highest effort at or below the target, else mark the role as needing a choice. `inherit-parent` and `auto` do not change. As policy targets before mapping to detected `provider/model#variant` references, `medium` shifts `claude-opus-5-5-xhigh-fast` to `claude-opus-5-5-high-fast` and `claude-opus-5-5-high-fast` to `claude-opus-5-5-medium-fast`, and `small` shifts them to `claude-opus-5-5-medium-fast` and `claude-opus-5-5-low-fast`. Opus 5.5 defaults request the fast speed model that `detect` links to Opus 5.5. If that fast tier is missing or the provider does not grant access, disclose the gap and mark the role as needing a choice. Fable 5.2 and Gemini use standard speed in these defaults; do not substitute a fast tier for them. Gemini 4 Neon targets run from `low` to `xhigh` with no `max` or `fast` tier, so its seat runs at `gemini-4-neon-xhigh`, its top level. A Gemini 4 Neon entry in a panel role takes its own target, `xhigh` moved by the budget, so as a policy target mapped to its detected `provider/model#variant`, `large` keeps `xhigh`, `medium` selects `high`, and `small` selects `medium`.

**(c) Show roles and confirm.** Show every role with its model, marking any real reference not in the detected set as needing a choice. Also list each line step 2 dropped. Ask whether to accept as-is or change specific roles, offering the detected models at `xhigh` or below plus `inherit-parent` and `auto` (both mean: this role runs on the parent chat model, which is how Auto users stay on Auto) as the options. Use the native `question` tool for this setup choice. For panel roles (arena runners, interrogate reviewers) the value is a list, and one subagent runs per entry, alias entries included, so the list length sets the count. `arena cross-judge pool` is also a list, but Arena runs one judge. It tries only values from a vendor other than the parent's, in list order, so order it by preference. Fable and the other Claude models are one vendor. An `inherit-parent` or `auto` value never judges. `swarm workers` is the default model for every worker unless a race or comparison assigns another model per arm.

### 4. Validate

**Every real model/variant confirmed; effort at xhigh or below?** Every real `provider/model#variant` written must be in the detected set and at `xhigh` or below. `inherit-parent` and `auto` always pass. If **no**, a chosen real reference is not available: go back to step 3(c) and ask again. If **yes**, write the rule.

### 5. Write the rule

**Atomically write pstack/models.json; defaults: 3; refresh role agents.** Write `pstack/models.json` with `pstack_models` (`write`), passing the confirmed budget and every role. It checks each real `provider/model#variant` value against the detected set and the `xhigh` ceiling, then atomically replaces the whole JSON file with the complete mapping (`defaults: 3`, `budget`, and `roles`, with arrays for panel roles), and reloads the role-agent definitions with ctx.agent.reload for future spawns. The table below names the original policy defaults to map against the catalog; do not write these slugs to the JSON file:

Use `general` for `auto` and `inherit-parent`, with no fixed model; alias entries in a panel list still count toward its fan-out.

```
feature, refactoring: claude-opus-5-5-xhigh-fast
bug-fix: claude-opus-5-5-xhigh-fast
perf-issue: claude-opus-5-5-xhigh-fast
hillclimb: claude-opus-5-5-xhigh-fast
judgment and prose: claude-opus-5-5-xhigh-fast
arena runners: claude-fable-5-2-high, claude-opus-5-5-high-fast, gemini-4-neon-xhigh
arena cross-judge pool: claude-opus-5-5-high-fast, gemini-4-neon-xhigh
swarm workers: claude-opus-5-5-high-fast
interrogate reviewers: claude-fable-5-2-high, claude-opus-5-5-high-fast, gemini-4-neon-xhigh
```

### 6. Confirm

Tell the user the role file was written and that it applies from the next spawn, in new and running sessions. Subagents that already exist keep their recorded model. Re-running this skill updates it.

### 7. Offer a verification skill (optional)

**Offer verification skill if missing.** Check whether the project has a way to drive the real app for proof (a `verify-*` skill, or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /create-verification-skill." On yes, invoke `/create-verification-skill` (resolves wherever pstack is installed: workspace, user, or plugin). On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

**Offer formal verification skill if missing.** Check whether the project already has a formal verification skill (a project skill that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /create-formal-verification-skill." On yes, invoke `/create-formal-verification-skill` (resolves wherever pstack is installed: workspace, user, or plugin). On no, move on without pushing.
