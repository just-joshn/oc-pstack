---
name: deslop
description: Remove AI-generated code slop and clean up code style
---

# Remove AI code slop

**OpenCode V2 (Preserved):** Bundle deslop as native skill and command; compare diff against main, remove only introduced slop, preserve behavior unless fixing a clear bug. No Cursor runtime.

1. **Check diff against main** and find the AI-generated slop introduced in the branch.
2. **Remove introduced AI code slop: comments, abnormal defensive checks, any casts, deep nesting, local style violations.** Only remove slop the branch introduced:
   - Extra comments that are unnecessary or inconsistent with local style
   - Defensive checks or try/catch blocks that are abnormal for trusted code paths
   - Casts to `any` used only to bypass type issues
   - Deeply nested code that should be simplified with early returns
   - Other patterns inconsistent with the file and surrounding codebase
3. **Keep behavior unchanged unless clear bug; prefer minimal focused edits** over broad rewrites.
4. **Concise final summary** (1-3 sentences).
