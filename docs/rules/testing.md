# Testing Rules

Scope: JavaScript and TypeScript projects. Use the repository's test tools and documented quality gates. Choose test types according to the behavior, dependencies, and risk of the project.

## Test strategy

- Test observable behavior and public contracts rather than incidental implementation details.
- Use fast, focused tests for logic that can be exercised independently. Use integration tests for boundaries and interactions that need real components or services. Use end-to-end tests for important system or user flows when those flows exist.
- Balance test scope, fidelity, execution cost, and failure diagnosis. Do not impose a fixed ratio of unit, integration, and end-to-end tests or require irrelevant test categories.
- Add or update regression tests for bug fixes where reproducible and practical. Add tests for new or changed behavior. Keep tests aligned with intentional contract changes.
- Test-driven development is an available workflow: establish a failing test, implement the behavior, verify the test passes, and refactor. Do not require test-first sequencing for every type of change.

Sources: [Google testing pyramid](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html), [Playwright best practices](https://playwright.dev/docs/best-practices), [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html).

## Coverage

- Measure coverage with the project's configured tools when coverage is useful and available. Review uncovered behavior, particularly new or high-risk code.
- Treat coverage as one indicator of test gaps, not proof of correctness. A test must make meaningful assertions; executing a line is not sufficient verification.
- Meet the repository's existing coverage gates. Establish or change targets based on risk, existing coverage, and project requirements. Do not impose a universal percentage or remove gates merely to make a change pass.
- Review coverage exclusions and threshold changes as part of code review.

Source: [Google code coverage best practices](https://testing.googleblog.com/2020/08/code-coverage-best-practices.html).

## Test cases

Select cases that are relevant to the contract and risk:

- Normal behavior and expected failure paths.
- Valid and invalid external inputs, missing or empty values, and boundary conditions where accepted or rejected by the interface.
- State transitions, permission failures, and error recovery where applicable.
- Relevant concurrency, timeouts, cancellation, and external dependency failures.

For security-sensitive behavior, include negative authorization and validation tests. Do not manufacture irrelevant invalid inputs for every internal function when the type or caller contract excludes those inputs.

Sources: [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html), [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), [OWASP authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## Test quality and reliability

- Give tests descriptive names and assertions that identify the expected behavior. Keep tests independent so they can run without relying on execution order or leaked mutable state.
- Prefer real implementations when practical. Use reliable fakes when appropriate. Use mocks for dependencies or failure cases that cannot reasonably be exercised with real implementations or fakes.
- Control test data, time, randomness, and external dependencies where required for repeatable results. Isolate tests from production systems and credentials.
- In browser tests, prefer user-facing locators and auto-retrying assertions. Avoid arbitrary sleeps and selectors tied to incidental markup. Do not depend on third-party websites that the project cannot control.
- Investigate flaky tests and fix their cause. Retries and temporary quarantine can help diagnose failures, but do not treat a retry as a substitute for a reliable test.

Sources: [Google test fidelity guidance](https://testing.googleblog.com/2024/02/increase-test-fidelity-by-avoiding-mocks.html), [Playwright best practices](https://playwright.dev/docs/best-practices).

## Verification

- [ ] Run tests relevant to the change and the repository's required test suite when possible.
- [ ] Check relevant failure cases, regressions, and coverage gaps.
- [ ] Run configured lint, type-check, and build checks as separate requirements where applicable.
- [ ] Do not weaken assertions, skip failing tests, or change coverage exclusions solely to obtain a passing result.
- [ ] Report the actual commands run, their results, and any checks that could not run. Do not claim unexecuted tests passed.

Project-specific settings: test runner, scripts, coverage metrics and thresholds, fixtures, service isolation, browser matrix, and required CI checks.
