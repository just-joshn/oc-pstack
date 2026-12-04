# benny

benny gives you two opencode automations for slack issue reports. one triages each report. the other reproduces confirmed bugs and may prepare a small draft fix.

the files in this directory are dormant setup and automation sources. they do not appear as slash skills.

## set it up

1. point opencode at [`FOR_AGENTS.md`](./FOR_AGENTS.md) and name the target repository.
2. let setup merge this whole directory into the target at `.opencode/automations/benny/`. it must preserve destination-only files and review conflicts instead of overwriting local edits.
3. let setup enable pstack in the target repository's `opencode.jsonc` for shared dependencies:

```jsonc
{
  "plugins": ["@justjoshn/opencode-pstack"]
}
```

4. keep user-owned configuration outside the copied pack, for example in `.opencode/benny/`. adapt [`configuration.example.yaml`](./templates/configuration.example.yaml) and [`feature-map.example.md`](./skills/reproduce-and-fix-issues/references/feature-map.example.md).
5. commit `opencode.jsonc`, `.opencode/automations/benny/`, and any secret-free configuration before creating either automation.
6. review each new automation in chat before setup creates it, or reconcile existing automations with opencode's native automation tools. then send a harmless test report and verify every source-channel post stays in the original thread.
