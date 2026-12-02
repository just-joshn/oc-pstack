### Runtime forensics

**You own the diagnosis. Instrument the live process, don't theorize from source.** The deliverable is a cited diagnosis, not a fix.

**OpenCode V2 (Preserved):** Read-only diagnosis; no automatic fix or PR. The control skill selects the relevant browser/CDP, process or profiling interface.

1. **Capture live signal via control skill: CPU profile, heap snapshot or CDP trace** on the matching surface: a CPU profile for a spinning process, a heap snapshot for a leak, a CDP trace for a visual glitch. A real artifact, not a guess.
2. **Reduce artifact to smoking gun; delegate bulk parsing.** The smoking gun is the function on the hot path, the retainer chain from the leaked object to a GC root, or the loop firing without input. Parse large artifacts in a subagent (the **guard-the-context-window** principle skill), keep the reduced finding in the main thread. Pick each subagent's reasoning level for the job, per the Subagents section.
3. **Prove mechanism with live instrumentation or hotfix.** Inject instrumentation via CDP eval on the running process, or hotfix the live code without reloading, to confirm the hypothesis cheaply.
4. **Map finding back to source: file, symbol, line**, the line that allocates or schedules.
5. Throughput checkpoint stays one line: `throughput checkpoint: n/a, read-only forensics`.

**Reply:** the signal captured, the reduced finding, how you proved the mechanism, the source location, artifact paths. No fix unless asked. Hand back to Bug fix or Perf once the cause is known.
