---
name: architect
description: "Sketch types, signatures, and module structure before code, then stay in the loop while implementation fills in. Use for /architect, 'architect this', 'design this', or non-trivial work where jumping to code would lock in the wrong shape."
disable-model-invocation: true
---

# Architect

**OpenCode V2 (Preserved):** Sketch two shapes and select state ownership, one way to do each task and least caller knowledge. Large or contested design delegates to arena.

1. **Trace every system change touches** before writing code.
2. **Sketch two different shapes: types, signatures, module boundaries.**
3. **Pick one state owner, one way to do each task, least caller knowledge:** the shape where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat.
4. **For large or contested design run arena instead** of sketching alone (the **arena** skill).
