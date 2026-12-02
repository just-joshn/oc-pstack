### Trace forensics

**You own the diagnosis from the artifact.**

**OpenCode V2 (Preserved):** Use an isolated subagent to parse large artifacts. Queryable SQLite and source attribution are retained; no fix unless requested.

Distinct from **Runtime forensics**, which instruments the live process. Here the capture already exists. The artifact is a fixed dataset, read it, don't re-run it. Keep tooling generic: a DevTools or trace parser for cpuprofile and `.json.gz`, a text editor for a spindump, your heap tooling for a heapsnapshot.

1. **Identify format; parse large artifacts in subagent.** Load it with the right tool. Parse in a subagent (the **principle-guard-the-context-window** skill) and keep the reduced finding in the main thread. Pick each subagent's reasoning level for the job, per the Subagents section.
2. **Transform raw artifact into queryable form (sqlite).** Dump the trace or heap snapshot into sqlite, one row per sample, frame, or node. Reach the queryable shape before you read.
3. **Narrow to cause: hot path, retainer chain or blocked thread.** Query for the frames that hold the most time and walk the call tree to the hot path. For a leak, follow the retainer chain from the leaked object to a GC root. For a spindump, find the thread stuck on-CPU or blocked and its wait reason.
4. **Attribute source: file, symbol, line** via the artifact's own symbols. A frame with no source mapping is not yet a diagnosis. Resolve the symbols, or say plainly the artifact does not carry them.
5. **Paired capture: diff; otherwise strongest supported hypothesis.** With a paired capture, diff the before and after artifacts to confirm. Otherwise, mark the finding as the strongest hypothesis the artifact supports, not a confirmed cause.
6. **Cited diagnosis; no fix unless asked; Bug fix or Perf issue if needed.** Route to Bug fix or Perf issue once the cause is known. Throughput checkpoint stays one line: `throughput checkpoint: n/a, read-only forensics`.

**Reply:** the artifact and format, the reduced finding, the source location, the artifact paths, and whether a paired capture confirmed it.
