/**
 * The public RPC contract. OpenCode's plugin guide asks a package to export `./rpc` so that other plugins and clients
 * can import the contract without loading the implementation.
 */
import { expect, test } from "bun:test";
import path from "node:path";
import manifest from "../../plugins/pstack/package.json" with { type: "json" };
import {
  PstackRpc,
  release,
  UPSTREAM_REVISION,
} from "../../plugins/pstack/src/rpc.js";

const ROOT = path.resolve(import.meta.dir, "..", "..", "plugins", "pstack");

async function packageModules(specifier: string) {
  const script = `await import(${JSON.stringify(specifier)}); console.log(JSON.stringify(Object.keys(require.cache)))`;
  const child = Bun.spawn(["bun", "-e", script], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(code, stderr).toBe(0);
  const loaded: unknown = JSON.parse(stdout);
  if (!Array.isArray(loaded))
    throw new Error(`Expected a module list, got ${stdout}`);
  return loaded
    .filter(
      (file): file is string =>
        typeof file === "string" && file.startsWith(`${ROOT}${path.sep}`),
    )
    .map((file) => path.relative(ROOT, file))
    .filter((file) => !file.startsWith(`node_modules${path.sep}`))
    .toSorted();
}

test("importing the ./rpc export evaluates only the contract and the package manifest", async () => {
  const entry = manifest.exports["./rpc"];
  expect(entry).toBe("./src/rpc.ts");
  expect(await packageModules(path.join(ROOT, entry))).toEqual([
    "package.json",
    path.join("src", "rpc.ts"),
  ]);
});

test("the contract reports the package version, the pinned upstream revision and the worker protocol", () => {
  expect(manifest.name).toBe("@justjoshn/opencode-pstack");
  expect(PstackRpc.id).toBe("pstack");
  expect(UPSTREAM_REVISION).toMatch(/^[0-9a-f]{40}$/);
  expect(release).toEqual({
    version: manifest.version,
    upstream: UPSTREAM_REVISION,
    workerProtocol: 1,
  });
});
