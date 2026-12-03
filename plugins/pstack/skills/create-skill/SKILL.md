---
name: create-skill
description: Write an OpenCode SKILL.md and validate its metadata, supporting files, and links to other skills.
---

# Create an OpenCode skill

1. Choose a unique lowercase kebab-case ID of 1–64 characters. For a project skill, put `SKILL.md` in `.opencode/skills/<id>/`. OpenCode derives the ID from the directory. The `name` field is a display label.
2. Frontmatter is optional at runtime. For a skill the model should discover, give it a `description` that says when to use it. For explicit invocation only, set the YAML key `opencode/autoinvoke: false` under `metadata`. The user can mention `@<id>`, or the agent can load it by exact ID with the `skill` tool when permitted.
3. Put supporting files beside `SKILL.md` in directories such as `references/` or `scripts/`. Use relative Markdown links for supporting paths and links to other skills' `SKILL.md` files. In instructions that tell the model to load a different skill, name its registered ID.
4. Run `bun <this skill's base directory>/validate.ts <path to the new SKILL.md> [extra skill root directory...]`. This authoring check requires a display name and description for new pstack-authored skills and resolves named skills against the skill's own root directory, this plugin's bundled skills, and any extra skill root directories passed on the command line. Verify the new ID can be loaded with OpenCode's `skill` tool. Test structural behavior with a representative input. Leave subjective advice to review. See the [OpenCode Skills docs](https://opencode.ai/docs/skills/).
