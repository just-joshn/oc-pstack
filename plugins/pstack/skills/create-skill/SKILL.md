---
name: create-skill
description: Write an OpenCode SKILL.md and validate its metadata, supporting files, and links to other skills.
---

# Create an OpenCode skill

1. Choose a unique lowercase kebab-case ID with 1 to 64 characters. Put a project skill in `.opencode/skills/<id>/SKILL.md`. OpenCode uses the directory name as the ID and the `name` field as the display label.
2. OpenCode accepts skills without frontmatter. To help the model discover a skill, add a `description` that says when to use it. To require explicit invocation, set `opencode/autoinvoke: false` under `metadata`. The user can mention `@<id>`, or the agent can load the exact ID with the `skill` tool if permitted.
3. Keep supporting files beside `SKILL.md` in directories such as `references/` or `scripts/`. Use relative Markdown links to supporting files and other skills' `SKILL.md` files. When you tell the model to load another skill, give its registered ID.
4. Run `bun <this skill's base directory>/validate.ts <path to the new SKILL.md> [extra skill root directory...]`. The validator requires a display name and description for new pstack skills. It looks for named skills beside the new skill, among the bundled skills, and in any extra roots you pass. Load the new ID with OpenCode's `skill` tool and test its instructions with a representative input. Leave subjective advice to review. See the [OpenCode skill documentation](https://opencode.ai/docs/skills/).
