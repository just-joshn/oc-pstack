# opencode-pstack

This repository develops **pstack for OpenCode V2.4.3**. The plugin package, `@justjoshn/opencode-pstack` (plugin ID
`pstack`), lives in [`plugins/pstack/`](./plugins/pstack/README.md). Its specification is
[pstack flowcharts used by the conformance tests](./test/fixtures/pstack-flowcharts.txt).

## Install

### From npm

Add `@justjoshn/opencode-pstack` to your OpenCode config (`~/.config/opencode/opencode.json(c)` or project
`opencode.json(c)`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@justjoshn/opencode-pstack"],
  "experimental": { "todo": true }
}
```

### From a local checkout

Use the Node.js version in `.node-version`. Run `npm ci` here, then add the package directory to your OpenCode config. From this directory:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./plugins/pstack"],
  "experimental": { "todo": true }
}
```

From any other config, use the path to `plugins/pstack`. See the [package README](./plugins/pstack/README.md#install)
for options and remote hosts.

## Layout

| Path                      | Contents                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `plugins/pstack/`         | The plugin package: `index.ts`, `src/`, `skills/`, `agents/`, `commands/`, `automations/`     |
| `upstream/`               | The pinned upstream snapshot, layout and substitution rules the vendored files are built from |
| `scripts/vendor.ts`       | Rebuilds the vendored files from `upstream/`                                                  |
| `scripts/derive-rules.ts` | Turns direct edits of vendored files into substitution rules                                  |
| `test/`                   | Unit, integration and live end-to-end tests                                                   |

## Checks

```sh
npm run check              # formatting, types, lint, build, coverage, and audit
npm test                   # unit tests
npm run test:integration   # private OpenCode 2.4.3 servers and packed skills
npm run test:vendored      # upstream watch-pr and statechart suites
npm run hooks:install      # optional local Git hooks
```

The upstream `watch-pr` suite and the packed skills exercised by integration still use Bun. Install Bun 1.4.5 for those tests.

[CONFORMANCE.md](./plugins/pstack/CONFORMANCE.md) records what is verified and what is not.

## Releases

Releases are driven by annotated SemVer tags (`vX.Y.Z` or `vX.Y.Z-<preid>.N`) matching the version in `package.json`,
`plugins/pstack/package.json`, and `plugins/pstack/CHANGELOG.md`. Pushing a `v*` tag runs
[`.github/workflows/release.yml`](./.github/workflows/release.yml), which verifies the suite, creates a draft GitHub
Release with the packed tarball and `SHA256SUMS.txt`, publishes `@justjoshn/opencode-pstack` to npm via OIDC Trusted
Publishing with provenance, and finalizes the GitHub Release.
