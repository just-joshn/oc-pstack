/**
 * Runs the test suites upstream ships inside its skills, unchanged and the way upstream's own package.json runs them,
 * in a temporary copy, so the shipped tree stays exactly as vendored.
 *
 *   bun scripts/vendored-tests.ts
 *
 * Each suite gets its own TMPDIR, removed with its copy, because some upstream tests leave temporary folders behind.
 * It is a canonical path: on macOS `os.tmpdir()` sits behind the `/var` symlink, and the statechart launcher test
 * builds a relative symlink that only resolves from the canonical folder.
 */
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..")

interface Suite {
  readonly name: string
  /** The folder to copy, relative to the package root. */
  readonly source: string
  /** Where to run, relative to the copy. */
  readonly cwd: string
  readonly install: readonly string[]
  readonly test: readonly string[]
}

const SUITES: readonly Suite[] = [
  // skills/poteto-mode/scripts/package.json: "test": "bun test watch-pr", installed from its bun.lock.
  {
    name: "watch-pr",
    source: "plugins/pstack/skills/poteto-mode/scripts",
    cwd: ".",
    install: ["bun", "install", "--frozen-lockfile"],
    test: ["bun", "test", "watch-pr"],
  },
  // skills/statechart/scripts/package.json: "test": "node --disable-warning=ExperimentalWarning --test test/*.test.ts".
  // Its tests read the skill's references, so the whole skill is copied.
  {
    name: "statechart",
    source: "plugins/pstack/skills/statechart",
    cwd: "scripts",
    install: ["bun", "install"],
    test: ["node", "--disable-warning=ExperimentalWarning", "--test", "test/*.test.ts"],
  },
]

async function exec(command: readonly string[], cwd: string, env: Record<string, string>) {
  const child = Bun.spawn([...command], { cwd, env, stdout: "inherit", stderr: "inherit" })
  return child.exited
}

async function main() {
  const temp = await realpath(tmpdir())
  const results: Array<{ name: string; code: number }> = []
  for (const suite of SUITES) {
    const work = await mkdtemp(path.join(temp, `oc-pstack-${suite.name}-`))
    const copy = path.join(work, "suite")
    const env = { ...process.env, TMPDIR: path.join(work, "tmp") } as Record<string, string>
    try {
      await mkdir(env.TMPDIR!)
      await cp(path.join(ROOT, suite.source), copy, {
        recursive: true,
        filter: (source) => !source.split(path.sep).includes("node_modules"),
      })
      const cwd = path.join(copy, suite.cwd)
      console.log(`\n== ${suite.name}: ${suite.install.join(" ")}`)
      let code = await exec(suite.install, cwd, env)
      if (code === 0) {
        console.log(`\n== ${suite.name}: ${suite.test.join(" ")}`)
        code = await exec(suite.test, cwd, env)
      }
      results.push({ name: suite.name, code })
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  }
  console.log("")
  for (const result of results)
    console.log(`${result.code === 0 ? "pass" : "FAIL"} ${result.name} (exit ${result.code})`)
  process.exit(results.every((result) => result.code === 0) ? 0 : 1)
}

if (import.meta.main) await main()
