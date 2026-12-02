### Authoring or modifying a skill

**You own the skill's voice.**

**OpenCode V2 (Adapter):** No official V2 built-in create-skill command was verified. Bundle a port-owned authoring skill based on native documented SKILL.md layout and validate metadata, supporting paths and cross-links. This is an implementation obligation, not an existing builtin. Test structural cases, skip subjective ones.

1. **Use port-owned create-skill; native SKILL.md format.** Load the bundled skill by ID, follow its authoring instructions and run its validator before proceeding.
2. **Validate name, description, referenced files, cross-skill links**: frontmatter has `name` and `description`, referenced files exist, cross-skill links resolve.
3. **Test cases if structural; skip if subjective.**
4. Run **Opening a PR**.

When in doubt, delete. Keep only prose that changes a decision. Tell it to do the thing and skip the reason. Explain only when the rule is confusing without one. Match tone to scope. Point at structural sources (types, READMEs, config) per the **encode-lessons-in-structure** principle skill. Delegate to other skills by path. Don't restate. A workflow you keep hitting but isn't captured → propose a new skill.

**Reply:** summary of the skill, key design decisions, validation notes.
