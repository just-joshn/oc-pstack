# opencode-pstack

This repository develops **pstack for OpenCode V2.4.3**. The plugin package, `@justjoshn/opencode-pstack` (plugin ID
`pstack`), lives in [`plugins/pstack/`](./plugins/pstack/README.md). Its specification is
[`opencode-v2-native-pstack-flowcharts.md`](./opencode-v2-native-pstack-flowcharts.md).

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

Run `bun install --frozen-lockfile` here, then add the package directory to your OpenCode config. From this directory:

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
bun run typecheck && bun run lint && bun run format:check
bun run test               # unit, including the design adherence test
bun run test:integration   # private OpenCode 2.4.3 servers
bun run test:vendored      # upstream's own watch-pr and statechart suites
```

[CONFORMANCE.md](./plugins/pstack/CONFORMANCE.md) records what is verified and what is not.

## Releases

Releases are driven by annotated SemVer tags (`vX.Y.Z` or `vX.Y.Z-<preid>.N`) matching the version in `package.json`,
`plugins/pstack/package.json`, and `plugins/pstack/CHANGELOG.md`. Pushing a `v*` tag runs
[`.github/workflows/release.yml`](./.github/workflows/release.yml), which verifies the suite, creates a draft GitHub
Release with the packed tarball and `SHA256SUMS.txt`, publishes `@justjoshn/opencode-pstack` to npm via OIDC Trusted
Publishing with provenance, and finalizes the GitHub Release.
