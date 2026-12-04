/**
 * Formatting, lint and type checks skip the pinned upstream snapshot and the tree scripts/vendor.ts generates from it,
 * and still check the port-owned files inside those roots. Prettier, ESLint and TypeScript each keep their own list,
 * so this test derives the vendored files from upstream/revisions.json and checks all three lists against it.
 */
import { test } from "node:test";
import { expect } from "expect";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ESLint } from "eslint";
import { getFileInfo } from "prettier";
import ts from "typescript";
import { REPO_ROOT } from "../paths.ts";

const PORT_OWNED = [
  "plugins/pstack/skills/create-skill/validate.ts",
  "plugins/pstack/skills/create-skill/SKILL.md",
  "plugins/pstack/automations/benny/check-verdict.ts",
];
const LINTABLE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

async function vendoredFiles() {
  const revisions: unknown = JSON.parse(
    await readFile(path.join(REPO_ROOT, "upstream/revisions.json"), "utf8"),
  );
  if (
    typeof revisions !== "object" ||
    revisions === null ||
    !("files" in revisions) ||
    !Array.isArray(revisions.files)
  )
    throw new Error("upstream/revisions.json has no files list");
  const files: string[] = [];
  for (const entry of revisions.files as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    if ("source" in entry && typeof entry.source === "string")
      files.push(`upstream/snapshot/${entry.source}`);
    if ("destination" in entry && typeof entry.destination === "string")
      files.push(entry.destination);
  }
  return files;
}

async function lintIgnorePatterns() {
  const manifest: unknown = JSON.parse(
    await readFile(path.join(REPO_ROOT, "package.json"), "utf8"),
  );
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("scripts" in manifest) ||
    typeof manifest.scripts !== "object" ||
    manifest.scripts === null ||
    !("lint" in manifest.scripts) ||
    typeof manifest.scripts.lint !== "string"
  )
    throw new Error("package.json has no lint script");
  return [...manifest.scripts.lint.matchAll(/--ignore-pattern "([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
}

function typeCheckedFiles() {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    path.join(REPO_ROOT, "tsconfig.json"),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  if (parsed === undefined) throw new Error("tsconfig.json could not be read");
  return new Set(
    parsed.fileNames.map((file) =>
      path.relative(REPO_ROOT, path.resolve(file)),
    ),
  );
}

await test("the formatter, linter and type checker skip every vendored file and check every port-owned one", async () => {
  const vendored = await vendoredFiles();
  expect(vendored.length).toBeGreaterThan(600);
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    ignorePatterns: await lintIgnorePatterns(),
  });
  const typeChecked = typeCheckedFiles();
  const prettierIgnored = async (file: string) =>
    (
      await getFileInfo(path.join(REPO_ROOT, file), {
        ignorePath: path.join(REPO_ROOT, ".prettierignore"),
      })
    ).ignored;

  const checked: string[] = [];
  for (const file of vendored) {
    if (!(await prettierIgnored(file))) checked.push(`prettier: ${file}`);
    if (LINTABLE.test(file) && !(await eslint.isPathIgnored(file)))
      checked.push(`eslint: ${file}`);
    if (typeChecked.has(file)) checked.push(`tsc: ${file}`);
  }
  expect(checked).toEqual([]);

  const skipped: string[] = [];
  for (const file of PORT_OWNED) {
    if (await prettierIgnored(file)) skipped.push(`prettier: ${file}`);
    if (LINTABLE.test(file) && (await eslint.isPathIgnored(file)))
      skipped.push(`eslint: ${file}`);
    if (LINTABLE.test(file) && !typeChecked.has(file))
      skipped.push(`tsc: ${file}`);
  }
  expect(skipped).toEqual([]);
});
