import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { REPO_ROOT } from "../paths.ts";
import { capture } from "../process.ts";

await test("failed OpenCode startup lets the test process exit and removes its fixture", async () => {
  const root = await mkdtemp(
    path.join(
      process.env["OC_PSTACK_TEST_TMP"] ?? tmpdir(),
      "oc-pstack-startup-",
    ),
  );
  try {
    const bin = path.join(root, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "opencode"), "#!/bin/sh\nexit 17\n", {
      mode: 0o755,
    });
    const { code, stderr } = await capture(
      [
        process.execPath,
        "--input-type=module",
        "-e",
        `import assert from "node:assert/strict";
         import { startServer } from "./test/integration/harness.ts";
         await assert.rejects(startServer(), /server exited 17/);`,
      ],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          OC_PSTACK_TEST_TMP: root,
          OC_PSTACK_KEEP_TMP: "0",
          PATH: `${bin}${path.delimiter}${process.env["PATH"] ?? ""}`,
        },
        timeout: 8_000,
      },
    );
    assert.equal(code, 0, stderr || "fixture did not exit cleanly");
    assert.deepEqual(await readdir(root), ["bin"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
