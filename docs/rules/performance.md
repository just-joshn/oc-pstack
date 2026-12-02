# Performance Rules

Scope: JavaScript and TypeScript application, service, library, and tool performance. Apply the sections relevant to the actual runtime. AI model selection and token costs are separate from application performance; do not hardcode model rankings or capability percentages as engineering rules.

## Measure before optimizing

- Establish performance goals from product requirements and expected workload. Use relevant metrics such as latency, throughput, memory, CPU usage, startup time, or transferred bytes.
- Measure a representative baseline before making performance-specific changes. Use profiling, benchmarks, or production telemetry to identify the actual bottleneck.
- Evaluate changes under comparable conditions with representative input sizes and deployment constraints. Verify correctness as well as performance. Report measured improvements and remaining limitations rather than assuming an optimization helped.
- Define project-specific performance budgets and regression checks where useful. Do not invent universal response-time, memory, or bundle-size thresholds.

Sources: [Node.js profiling](https://nodejs.org/learn/getting-started/profiling), [Node.js performance measurement APIs](https://nodejs.org/api/perf_hooks.html), [web.dev performance budgets](https://web.dev/articles/your-first-performance-budget), [web.dev Web Vitals](https://web.dev/articles/vitals).

## Algorithms and resource use

- Consider time and space complexity for code that handles large inputs, repeated operations, or critical paths. Choose data structures and algorithms appropriate to the expected workload.
- Avoid unnecessary repeated work and unbounded resource consumption. Prefer a simpler correct implementation when a more complex optimization has no demonstrated benefit.
- Introduce caching or memoization when it addresses a measured or expected material cost. Define validity, invalidation, and memory limits appropriate to the cache. Do not let a cache change required correctness or expose private data.

Sources: [Node.js event loop guidance](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop), [web.dev HTTP cache](https://web.dev/articles/http-cache), [React useMemo](https://react.dev/reference/react/useMemo), [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html).

## Node.js services and tools

- In request-serving and concurrent workloads, keep event-loop callbacks and worker-pool tasks reasonably short. Avoid synchronous blocking operations on latency-sensitive request paths.
- Bound expensive operations and untrusted input sizes. Avoid regular expressions or other operations with pathological worst-case execution time on attacker-controlled inputs.
- For expensive computation, partition the work or offload it to an appropriate worker mechanism when measurement and workload justify it. Do not assume that increasing concurrency always increases throughput.
- Profile CPU, memory, and event-loop behavior when investigating bottlenecks. Select performance measures and diagnostic tools appropriate to the deployed Node.js version.

Sources: [Node.js event loop guidance](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop), [Node.js profiling](https://nodejs.org/learn/getting-started/profiling), [Node.js performance measurement APIs](https://nodejs.org/api/perf_hooks.html), [Node.js security best practices](https://nodejs.org/learn/getting-started/security-best-practices).

## Browser applications

- Use field measurements to assess actual user experience when available and lab measurements to investigate and reproduce problems.
- For web pages, use Google's current Core Web Vitals good thresholds as reference goals at the 75th percentile of page loads, evaluated separately on mobile and desktop: Largest Contentful Paint (LCP) at most 2.5 seconds; Interaction to Next Paint (INP) at most 200 milliseconds; Cumulative Layout Shift (CLS) at most 0.1.
- Reduce unnecessary JavaScript shipped and executed. Split or defer code that is not required for initial rendering when beneficial. Verify the effect on loading and interaction rather than assuming smaller individual chunks are always better.
- Reduce long main-thread tasks, use appropriate caching directives, and avoid unnecessary network requests. Do not cache private responses in shared caches.
- For React, treat `useMemo` as a performance optimization, not a correctness requirement. Profile expensive recalculations and renders. Consider the installed framework and compiler's automatic optimization capabilities before adding manual memoization.

Sources: [web.dev Web Vitals](https://web.dev/articles/vitals), [web.dev code splitting](https://web.dev/articles/reduce-javascript-payloads-with-code-splitting), [web.dev long tasks](https://web.dev/articles/optimize-long-tasks), [web.dev HTTP cache](https://web.dev/articles/http-cache), [React useMemo](https://react.dev/reference/react/useMemo).

## Completion checks

- [ ] Relevant performance requirements and workloads are understood.
- [ ] Performance-sensitive changes have a baseline and comparable verification where practical.
- [ ] Applicable resource limits, cache correctness, and regression checks have been considered.
- [ ] Report measurements, conditions, and any unverified performance claims accurately.

Project-specific settings: latency and throughput targets, resource limits, traffic assumptions, browser support, performance budgets, benchmarking environment, and monitoring tools.
