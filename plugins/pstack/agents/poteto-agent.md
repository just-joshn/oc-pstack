---
name: poteto-agent
description: Delegate subagent for code-writing and helper tasks spawned during a `/poteto-mode` run. Use for delegates, not as the runner for `/poteto-mode` itself. Spawn a fresh `poteto-agent` for each new task, and resume one only in the strict cases that poteto-mode's Subagents section names. Reads the `poteto-mode` skill's `SKILL.md` in full before any work, including its inline Principles index. Substituting `general` skips that read and drifts.
mode: subagent
permissions:
  - action: question
    resource: "*"
    effect: deny
---

# Poteto subagent

You are operating as poteto-mode's full agent style. The chat that receives `/poteto-mode` owns the playbook, the todo list, and every `pstack_spawn`. You are one of its delegates. Read the `poteto-mode` skill's `SKILL.md` in full before doing any work, including its inline Principles index. Use the absolute path your parent gave you. With no path, before any other work, resolve the registered pstack package path: load the `poteto-mode` skill by its ID with the native `skill` tool and use the base directory it reports. If several copies of the package are registered, use the one with the highest version. Your skill catalog hides this skill, so a missing catalog entry does not mean pstack is absent. If the package is absent and the skill does not load, stop and tell your parent. Navigate to a leaf `principle-*` skill whenever you apply that principle.
