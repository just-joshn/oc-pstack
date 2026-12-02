# Coding Style Rules

Scope: JavaScript and TypeScript projects. Apply framework-specific rules only when that framework is in use. Follow the repository's documented conventions and supported tool versions. These rules summarize official guidance rather than prescribe a universal formatting standard.

## Readability and maintainability

- Use clear names that describe purpose. Keep modules and functions focused on related responsibilities.
- Prefer straightforward code over unnecessary abstractions, duplication, or complexity. Split code when doing so improves comprehension or cohesion; do not split solely to meet a line count.
- Follow the repository's folder structure, naming conventions, formatting, and lint configuration. Use the existing formatter and linter rather than introducing competing tools.
- Prefer `const` for bindings that are not reassigned and `let` when reassignment is needed. Remember that `const` does not make objects immutable.
- Give non-obvious constants meaningful names. Keep self-explanatory literals where they improve readability. Keep secrets out of source code.
- Explain non-obvious design decisions and constraints in comments. Keep public API documentation and relevant examples accurate.
- Treat file length, function length, and nesting limits as configurable maintainability checks, not universal requirements. Do not introduce arbitrary numeric limits.

Sources: [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html), [Google TypeScript style guide](https://google.github.io/styleguide/tsguide.html), [ESLint rules](https://eslint.org/docs/latest/rules/), [ESLint max-lines](https://eslint.org/docs/latest/rules/max-lines), [ESLint no-magic-numbers](https://eslint.org/docs/latest/rules/no-magic-numbers).

## Type safety and runtime compatibility

- For new TypeScript projects, use strict type checking (`strict: true`). Preserve strict checking in existing projects. Migrate legacy configurations deliberately rather than disabling checks to make a change pass.
- Use inference where the type is clear; explicitly describe public contracts or ambiguous types when useful. Prefer precise types over `any`. Use `unknown` for genuinely unknown values and narrow them before use.
- Avoid unjustified type assertions, non-null assertions, and suppression directives. Type assertions do not validate runtime data.
- Consider `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` according to the project's needs and migration constraints.
- Match TypeScript's module, module resolution, target, and library settings to the actual runtime, bundler, and package format. Do not impose one configuration on every project.
- Run the project's TypeScript checker independently of transpilation when the build tool does not type-check. Use the project's recommended lint configuration; for TypeScript, prefer type-aware linting when supported by the project.

Sources: [TypeScript configuration reference](https://www.typescriptlang.org/tsconfig/), [TypeScript everyday types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html), [TypeScript narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html), [TypeScript compiler options by environment](https://www.typescriptlang.org/docs/handbook/modules/guides/choosing-compiler-options.html), [typescript-eslint typed linting](https://typescript-eslint.io/getting-started/typed-linting/), [typescript-eslint no-explicit-any](https://typescript-eslint.io/rules/no-explicit-any/).

## Mutation and state

- Respect ownership and mutation contracts. Do not introduce unintended changes to caller-owned objects, shared state, or values that are documented as immutable.
- Permit deliberate mutation of locally owned data and APIs that explicitly require mutation. Copy data when an immutable update is required; remember that object spread is shallow.
- In React, keep render logic pure, treat props and state as immutable, and perform side effects outside render. Local mutation of newly created values during render is permitted. Follow the Rules of React and Hooks.

Sources: [React purity and local mutation](https://react.dev/learn/keeping-components-pure), [Rules of React](https://react.dev/reference/rules), [TypeScript everyday types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html).

## Error handling and asynchronous code

- Handle errors where recovery, translation, cleanup, or useful context is possible. Let errors propagate to the appropriate handler otherwise; avoid redundant catch-and-rethrow blocks.
- Reject or throw `Error` objects for failures. When wrapping a caught exception, preserve the original with `cause` where supported by the target runtime. Use `finally` or an appropriate resource-management mechanism for required cleanup.
- Await, return, or otherwise handle promises, including rejections. Intentionally detached tasks still need a defined failure-handling strategy. Avoid accidental floating promises.
- Separate diagnostic details from user-facing errors. Follow `security.md` for safe error reporting and logging.
- Remove temporary debugging output. Use the repository's logging conventions. Intentional console output is valid in command-line tools and other contexts that require it.

Sources: [ESLint no-useless-catch](https://eslint.org/docs/latest/rules/no-useless-catch), [ESLint preserve-caught-error](https://eslint.org/docs/latest/rules/preserve-caught-error), [typescript-eslint no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/), [ESLint no-console](https://eslint.org/docs/latest/rules/no-console), [ESLint rules](https://eslint.org/docs/latest/rules/), [OWASP error handling](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html).

## Runtime input validation

- Validate untrusted data at trust boundaries, including external API responses, requests, files, environment configuration, and other external data when applicable. Check format and business constraints before use.
- Use the project's established runtime validation mechanism. Static TypeScript types do not replace runtime validation. Do not require a specific validation library across unrelated projects.
- Follow the additional security requirements in `security.md`.

Sources: [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), [TypeScript everyday types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html).

## Completion checks

- [ ] The change follows repository conventions and has a clear purpose.
- [ ] Applicable lint, formatting, type-check, and build checks pass.
- [ ] Relevant tests cover the changed behavior; follow `testing.md`.
- [ ] Error handling, input validation, and mutation behavior match their contracts.
- [ ] Public documentation is updated when behavior or interfaces change.
- [ ] Any checks that could not run or pre-existing failures are reported accurately.

Project-specific settings belong in the repository's documented configuration: naming, directory structure, formatter, lint rules, TypeScript options, supported runtime versions, and check commands.
