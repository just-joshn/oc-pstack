/**
 * Each suite gets its own TMPDIR, removed with its copy, because some upstream tests leave temporary folders behind.
 * It is a canonical path: on macOS `os.tmpdir()` sits behind the `/var` symlink, and the statechart launcher test
 * builds a relative symlink that only resolves from the canonical folder.
 */
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

interface Suite {
  readonly name: string;
  readonly source: string;
  readonly cwd: string;
  readonly install: readonly [string, ...string[]];
  readonly test: readonly [string, ...string[]];
}

const statechartNode =
  process.platform === "darwin" && process.arch === "arm64"
    ? "node-bin-darwin-arm64"
    : `node-${process.platform}-${process.arch}`;

const SUITES: readonly Suite[] = [
  {
    name: "watch-pr",
    source: "plugins/pstack/skills/poteto-mode/scripts",
    cwd: ".",
    install: ["bun", "install", "--frozen-lockfile"],
    test: ["bun", "test", "watch-pr"],
  },
  // Its tests read the skill's references, so the whole skill is copied.
  {
    name: "statechart",
    source: "plugins/pstack/skills/statechart",
    cwd: "scripts",
    install: ["npm", "install", "--ignore-scripts"],
    // Node 26.14.0 prints an extra ESM source line when a view throws null.
    // Run upstream's unchanged test command with the last unaffected Node release.
    test: [
      "npm",
      "exec",
      "--yes",
      "--ignore-scripts",
      `--package=${statechartNode}@26.13.1`,
      "--",
      "sh",
      "-c",
      "node --version && npm test --ignore-scripts",
    ],
  },
];

function exec(
  [command, ...args]: readonly [string, ...string[]],
  cwd: string,
  env: NodeJS.ProcessEnv,
) {
  return new Promise<number>((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code) => {
      resolve(code ?? 1);
    });
  });
}

async function main() {
  const temp = await realpath(tmpdir());
  const results: { name: string; code: number }[] = [];
  for (const suite of SUITES) {
    const work = await mkdtemp(path.join(temp, `oc-pstack-${suite.name}-`));
    const copy = path.join(work, "suite");
    const tmp = path.join(work, "tmp");
    const env = { ...process.env, TMPDIR: tmp };
    try {
      await mkdir(tmp);
      await cp(path.join(ROOT, suite.source), copy, {
        recursive: true,
        filter: (source) => !source.split(path.sep).includes("node_modules"),
      });
      const cwd = path.join(copy, suite.cwd);
      console.log(`\n== ${suite.name}: ${suite.install.join(" ")}`);
      let code = await exec(suite.install, cwd, env);
      if (code === 0) {
        console.log(`\n== ${suite.name}: ${suite.test.join(" ")}`);
        code = await exec(suite.test, cwd, env);
      }
      results.push({ name: suite.name, code });
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
  console.log("");
  for (const result of results)
    console.log(
      `${result.code === 0 ? "pass" : "FAIL"} ${result.name} (exit ${String(result.code)})`,
    );
  process.exit(results.every((result) => result.code === 0) ? 0 : 1);
}

if (import.meta.main) await main();
