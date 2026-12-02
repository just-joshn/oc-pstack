### Investigation

**You own the answer. Plan, route, write.**

**OpenCode V2 (Preserved):** Read-only; no PR-opening transition appears. Native read/grep/glob and shell probes supply evidence; do not widen to code changes.

Investigation requests are read-only. They produce a cited explanation or a recommendation, not a code change. Native `read`, `grep` and `glob` tools and read-only shell probes are the evidence sources.

1. **Trace the code the question is about.**
2. **Motivation question: why**. For motivation questions, also route through the **why** skill.
3. Throughput checkpoint stays one line: **throughput checkpoint: n/a, read-only investigation**.
4. Produce the output: **Overview / Key Concepts / How It Works / Where Things Live / Gotchas; or recommendation + tradeoffs** (a tradeoffs table when the request is a decision between alternatives).
5. **Apply unslop to the reply**, using the **unslop** skill.

No PR, no babysit, no `architect` unless the investigation precedes a code change. If it does, hand back to the user and re-route to Bug fix or Feature.

**Reply:** the investigation output. For "are we sure?" answers, include your real judgment with reasons. Push back if the premise is wrong (see Autonomy).
