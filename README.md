# opencode-pstack

This repository develops **pstack for OpenCode V2.4.3**. The plugin package, `@justjoshn/opencode-pstack` (plugin ID
`pstack`), lives in [`plugins/pstack/`](./plugins/pstack/README.md). Its single source of truth is Cursor's pstack
plugin at the commit pinned in [`upstream/revisions.json`](./upstream/revisions.json). Every shipped difference from
that text is a substitution rule in [`upstream/substitutions.yaml`](./upstream/substitutions.yaml) that swaps a Cursor
mechanism for its OpenCode one.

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

Use the Node.js version in `.node-version`. Run `npm ci` and then `npm run setup` here, then add the package directory to your OpenCode config. From this directory:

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

npm installs Bun 1.4.5 as a dev dependency. The upstream `watch-pr` suite and the packed skills that the integration tests run still use it. `npm run setup` places the OpenCode and Bun binaries, because `.npmrc` disables install scripts. It also applies the reviewed declaration fix for `@opencode/ai` in `scripts/setup.ts`.

The checks skip `upstream/snapshot` and the files `npm run vendor` generates from it, because those must stay byte-identical to upstream. `npm run vendor` and its drift check cover them instead. `test/unit/vendored-paths.test.ts` keeps the Prettier, ESLint and TypeScript exclusions in step with `upstream/revisions.json`.

[CONFORMANCE.md](./plugins/pstack/CONFORMANCE.md) records what is verified and what is not.

## Releases

Releases are driven by annotated SemVer tags (`vX.Y.Z` or `vX.Y.Z-<preid>.N`) matching the version in `package.json`,
`plugins/pstack/package.json`, and `plugins/pstack/CHANGELOG.md`. Pushing a `v*` tag runs
[`.github/workflows/release.yml`](./.github/workflows/release.yml), which verifies the suite, creates a draft GitHub
Release with the packed tarball and `SHA256SUMS.txt`, publishes `@justjoshn/opencode-pstack` to npm via OIDC Trusted
Publishing with provenance, and finalizes the GitHub Release.
