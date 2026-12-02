# Git Workflow Rules

Scope: Git repositories for JavaScript and TypeScript projects. Follow the repository's contribution policy, branch conventions, merge strategy, release process, and required checks. GitHub-specific controls apply when the repository uses GitHub.

## Change preparation

- Inspect the relevant code, repository instructions, working tree, and current branch before editing. Preserve unrelated changes.
- Keep changes focused and reviewable. Separate unrelated work and large mechanical refactors where practical. Plan substantial or risky changes before implementation.
- Implement the intended behavior, verify it using the applicable rules in `coding-style.md`, `testing.md`, `security.md`, and `performance.md`, and review the diff before committing.
- If using AI coding tools, provide repository context and a way to verify the work. Use planning or delegated agents when useful and available, not as mandatory steps for every change. Verify their output and retain required review and permission controls.

Sources: [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow), [Google small changes](https://google.github.io/eng-practices/review/developer/small-cls.html), [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html), [Claude Code best practices](https://code.claude.com/docs/en/best-practices).

## Branches and commits

- Use the repository's branch workflow and descriptive branch names. Create a branch from the intended base when the workflow requires it. Prefixes such as `feature/` and `fix/` are optional conventions, not Git requirements.
- Make coherent commits with informative descriptions of what changed and why. Inspect staged changes before committing. Do not include unrelated modifications, secrets, or unintended generated artifacts.
- Avoid rewriting published history that others rely on. Coordinate any required history rewrite; do not force-push to shared or protected branches without authorization.
- Push to the intended remote and branch. Use `git push -u <remote> <branch>` when establishing an upstream is needed. Do not hardcode a remote or assume the base branch is always `main`.

Sources: [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow), [Google change descriptions](https://google.github.io/eng-practices/review/developer/cl-descriptions.html), [Git diff](https://git-scm.com/docs/git-diff), [Git push](https://git-scm.com/docs/git-push), [Git rebasing](https://git-scm.com/book/en/v2/Git-Branching-Rebasing).

## Commit message convention

When the repository uses Conventional Commits 1.0.0, follow its complete specification. Otherwise use the repository's established commit format.

```text
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

- Use `feat` for new functionality and `fix` for bug fixes. Other types are allowed and should follow the project's agreed convention.
- If present, the scope identifies the affected area and is enclosed in parentheses. Use `!` immediately before the colon or a `BREAKING CHANGE: <description>` footer, or both, to indicate a breaking change in accordance with the specification.
- Separate an optional body from the description by a blank line. Format footers according to the specification.
- Follow the repository's release tooling and versioning policy. Do not assume all projects require Conventional Commits or semantic versioning.

Source: [Conventional Commits 1.0.0 specification](https://www.conventionalcommits.org/en/v1.0.0/).

## Pull requests and code review

- Identify the actual target branch and review the complete proposed change, including its relevant commits. Refresh the target reference as needed; use a three-dot diff to inspect committed changes since the merge base. Review uncommitted and staged changes separately when present.

```sh
# Replace BASE_REF with the actual, up-to-date target branch reference.
git status --short
git diff
git diff --cached
git log BASE_REF..HEAD
git diff BASE_REF...HEAD
```

- Describe what changed, why, relevant implementation decisions, and compatibility or deployment implications. Include the verification performed, actual results, and remaining checks or known issues. Do not present planned tests as completed.
- Request required reviewers and resolve relevant review findings. Review functionality, design, complexity, test quality, maintainability, and documentation; include security and performance concerns when affected.
- Use the project's approved merge strategy and ensure required checks and approvals are satisfied before merging. Do not bypass required reviews or status checks to complete a task.

Sources: [Git diff](https://git-scm.com/docs/git-diff), [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow), [Google change descriptions](https://google.github.io/eng-practices/review/developer/cl-descriptions.html), [Google code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html).

## Repository protection and continuous integration

- For important shared branches, use repository protection or rulesets as appropriate to the project's risk and collaboration model. Require the relevant status checks and reviews; restrict force pushes, deletions, and bypasses according to policy.
- Configure CI to run the project's applicable formatting, lint, type-check, test, build, and security checks. Use reproducible dependency installation; follow `security.md` for CI and dependency security.
- Treat required checks as enforceable repository settings rather than relying on written instructions alone.
- Report failed, blocked, skipped, and unexecuted checks accurately. Do not weaken or circumvent verification solely to get a passing status.

Sources: [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [GitHub standardizing pull requests](https://docs.github.com/en/pull-requests/reference/managing-and-standardizing-pull-requests), [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use), [Node.js security best practices](https://nodejs.org/learn/getting-started/security-best-practices).

Project-specific settings: branch naming, base branch, remotes, commit convention, required reviewers and checks, CI commands, permitted merge strategies, release process, and approval requirements for privileged operations.
