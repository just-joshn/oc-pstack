---
name: create-skill
description: Write an OpenCode SKILL.md and validate its metadata, supporting files, and links to other skills.
---

# Create an OpenCode skill

1. Choose a unique lowercase kebab-case ID. For a project skill, put `SKILL.md` in `.opencode/skills/<id>/`. OpenCode derives the ID from the directory, not the frontmatter.
2. Give it YAML frontmatter with a nonempty `name` and a `description` that says when to use it. For explicit invocation only, set `metadata` → `opencode/autoinvoke` to `false`.
3. Put supporting files beside `SKILL.md` in directories such as `references/` or `scripts/`. Use relative Markdown links for supporting paths and links to other skills' `SKILL.md` files. In instructions that tell the model to load a different skill, name its registered ID.
4. Run `bun <this skill's base directory>/validate.ts <path to the new SKILL.md>`. Resolve every diagnostic and verify the new ID can be loaded with OpenCode's `skill` tool. Test structural behavior with a representative input. Leave subjective advice to review.
