import {
  after as afterAll,
  before as beforeAll,
  test,
  describe,
} from "node:test";
import { expect } from "expect";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import {
  cp,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { REPO_ROOT as ROOT } from "../paths.ts";
import { capture } from "../process.ts";

let copy: string;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function vendor(root: string) {
  const { stdout, stderr, code } = await capture(
    [process.execPath, "scripts/vendor.ts"],
    { cwd: root },
  );
  return { code, output: `${stdout}${stderr}` };
}

function derive(edited: string) {
  return capture(
    [
      process.execPath,
      "scripts/derive-rules.ts",
      "--id",
      "test",
      "--spec",
      "test",
      "--why",
      "test",
      edited,
    ],
    { cwd: copy },
  );
}

async function mutated(file: string, change: (text: string) => string) {
  const target = path.join(copy, file);
  const original = await readFile(target);
  await writeFile(target, change(original.toString("utf8")));
  try {
    return await vendor(copy);
  } finally {
    await writeFile(target, original);
  }
}

await describe("vendor", async () => {
  beforeAll(
    async () => {
      copy = await mkdtemp(
        path.join(await realpath(tmpdir()), "oc-pstack-vendor-"),
      );
      const skip = new Set([
        "node_modules",
        ".git",
        ".tmp",
        ".test-dist",
        "dist",
        "test",
      ]);
      await cp(ROOT, copy, {
        recursive: true,
        filter: (source) => {
          const [first] = path.relative(ROOT, source).split(path.sep);
          return first === undefined || !skip.has(first);
        },
      });
      await symlink(
        path.join(ROOT, "node_modules"),
        path.join(copy, "node_modules"),
        "dir",
      );
    },
    { timeout: 60_000 },
  );

  afterAll(async () => {
    if (copy) await rm(copy, { recursive: true, force: true });
  });

  await test(
    "the pinned snapshot generates the shipped resource tree",
    { timeout: 60_000 },
    async () => {
      const result = await vendor(copy);
      assert.equal(result.code, 0, result.output);
      expect(
        await readFile(
          path.join(copy, "plugins/pstack/skills/poteto-mode/SKILL.md"),
          "utf8",
        ),
      ).toContain("pstack_spawn");
      expect(
        await readFile(
          path.join(
            copy,
            "plugins/pstack/skills/principle-prove-it-works/SKILL.md",
          ),
          "utf8",
        ),
      ).toBe(
        await readFile(
          path.join(
            copy,
            "upstream/snapshot/pstack/skills/principle-prove-it-works/SKILL.md",
          ),
          "utf8",
        ),
      );
    },
  );

  await test(
    "vendoring preserves files it never owned and refuses to overwrite a local edit",
    { timeout: 60_000 },
    async () => {
      const directory = path.join(copy, "plugins/pstack/skills/why");
      const note = path.join(directory, "maintainer-notes.md");
      await writeFile(note, "local work");
      expect((await vendor(copy)).code).toBe(0);
      expect(await readFile(note, "utf8")).toBe("local work");
      const result = await mutated(
        "plugins/pstack/skills/why/SKILL.md",
        (text) => `${text}\nlocal edit\n`,
      );
      expect(result.code).toBe(1);
      expect(result.output).toContain(
        "Vendoring would overwrite or remove local files",
      );
    },
  );

  await test(
    "a rejected derivation leaves the substitutions file unchanged",
    { timeout: 60_000 },
    async () => {
      const manifest = path.join(copy, "upstream/substitutions.yaml");
      const before = await readFile(manifest, "utf8");
      const edited = "plugins/pstack/skills/why/SKILL.md";
      const target = path.join(copy, edited);
      const original = await readFile(target, "utf8");
      try {
        await writeFile(target, `${original}\nAskQuestion\n`);
        const { code, stderr } = await derive(edited);
        expect(code).toBe(1);
        expect(stderr).toContain("unreviewed Cursor question tool");
        expect(await readFile(manifest, "utf8")).toBe(before);
      } finally {
        await writeFile(target, original);
      }
    },
  );

  await test(
    "an edit inside the shipping playbook derives a rule, because every substitution lives in the manifest",
    { timeout: 60_000 },
    async () => {
      const manifest = path.join(copy, "upstream/substitutions.yaml");
      const before = await readFile(manifest, "utf8");
      const edited = "plugins/pstack/skills/poteto-mode/playbooks/shipping.md";
      const target = path.join(copy, edited);
      const original = await readFile(target, "utf8");
      try {
        await writeFile(
          target,
          original.replace(
            "Leave the stack alone while it lands.",
            "Leave the stack alone while it is landing.",
          ),
        );
        const { code, stdout, stderr } = await derive(edited);
        if (code !== 0) throw new Error(`${stdout}${stderr}`);
        expect(await readFile(manifest, "utf8")).toContain(
          "Leave the stack alone while it is landing.",
        );
      } finally {
        await writeFile(manifest, before);
        await writeFile(target, original);
      }
    },
  );

  await test(
    "drift in the pinned snapshot is caught by its blob hash",
    { timeout: 60_000 },
    async () => {
      const result = await mutated(
        "upstream/snapshot/pstack/skills/why/SKILL.md",
        (text) => text.replace("why", "Why"),
      );
      expect(result.code).toBe(1);
      expect(result.output).toContain(
        "pstack/skills/why/SKILL.md: snapshot bytes do not match pinned blob",
      );
    },
  );

  await test(
    "a substitution whose match count changed is caught",
    { timeout: 60_000 },
    async () => {
      const result = await mutated("upstream/substitutions.yaml", (text) =>
        text.replace(
          "  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 1",
          "  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 2",
        ),
      );
      expect(result.code).toBe(1);
      expect(result.output).toContain(
        "rule poteto-mode.kickoff-agents expected 2 match(es), found 1",
      );
    },
  );

  await test(
    "a Cursor-specific token no reviewed entry covers is caught",
    { timeout: 60_000 },
    async () => {
      const entry =
        '  - file: pstack/skills/poteto-help/SKILL.md\n    count: 1\n    why: "Provenance: the public upstream original is the unadapted Cursor file."\n    match: |-\n      Its upstream original, written for Cursor, is\n';
      const result = await mutated("upstream/substitutions.yaml", (text) => {
        expect(text).toContain(entry);
        return text.replace(entry, "");
      });
      expect(result.code).toBe(1);
      expect(result.output).toContain(
        "plugins/pstack/skills/poteto-help/SKILL.md",
      );
    },
  );

  await test(
    "a Git checkout protects local changes and new paths claimed by the vendor layout",
    { timeout: 60_000 },
    async () => {
      const owned = "plugins/pstack/skills/why/SKILL.md";
      const claimed = "plugins/pstack/skills/why/local-only.md";
      const note = path.join(copy, claimed);
      const git = (args: string[]) =>
        spawnSync("git", args, {
          cwd: copy,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
          },
        });
      for (const args of [
        ["init", "--quiet"],
        ["add", "--", owned],
        [
          "-c",
          "user.name=Vendor Test",
          "-c",
          "user.email=vendor@example.test",
          "-c",
          "core.hooksPath=/dev/null",
          "commit",
          "--quiet",
          "-m",
          "Fixture",
        ],
      ]) {
        const result = git(args);
        if (result.status !== 0)
          throw new Error(result.stderr, { cause: result.error });
      }
      const edited = await mutated(owned, (text) => `${text}\nlocal edit\n`);
      expect(edited.code).toBe(1);
      expect(edited.output).toContain(`local files:\n${owned}`);

      await writeFile(note, "local work");
      const collision = await mutated("upstream/revisions.json", (text) => {
        const parsed: unknown = JSON.parse(text);
        if (!isRecord(parsed) || !Array.isArray(parsed["layout"]))
          throw new Error("expected a revisions layout");
        parsed["layout"].unshift({
          source: "pstack/skills/why/SKILL.md",
          destination: claimed,
        });
        return JSON.stringify(parsed);
      });
      expect(collision.code).toBe(1);
      expect(collision.output).toContain(claimed);
      expect(await readFile(note, "utf8")).toBe("local work");
      expect(await readFile(path.join(copy, owned), "utf8")).toContain("# Why");
    },
  );
});
