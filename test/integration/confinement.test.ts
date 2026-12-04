import {
  after as afterAll,
  before as beforeAll,
  test,
  describe,
} from "node:test";
import { expect } from "expect";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { confinementPermissions } from "../e2e/world.ts";
import {
  at,
  call,
  promptAndWait,
  resultText,
  type Server,
  startServer,
  toolCalls,
} from "./harness.ts";

let server: Server;
let protectedHome: string;

await describe("confinement", async () => {
  beforeAll(
    async () => {
      protectedHome = await realpath(
        await mkdtemp(path.join(tmpdir(), "oc-pstack-protected-home-")),
      );
      await mkdir(path.join(protectedHome, ".config", "gh"), {
        recursive: true,
      });
      await writeFile(
        path.join(protectedHome, ".config", "gh", "hosts.yml"),
        "github.com:\n    user: someone\n",
      );
      server = await startServer({
        config: { permissions: confinementPermissions(protectedHome) },
      });
    },
    { timeout: 120_000 },
  );

  afterAll(async () => {
    await server.stop();
    await rm(protectedHome, { recursive: true, force: true });
  });

  await test(
    "the model's file tools cannot reach the protected home folder, and it cannot read the keychain or print a gh token",
    { timeout: 90_000 },
    async () => {
      const session = await server.client.session.create({
        ...at(server),
        title: "confinement",
      });
      const secret = path.join(protectedHome, ".config", "gh", "hosts.yml");
      await promptAndWait(
        server,
        session.id,
        [
          call("read", { path: secret }),
          call("write", {
            path: path.join(protectedHome, "planted.txt"),
            content: "x",
          }),
          call("shell", {
            command: "security find-generic-password -s gh:github.com -w",
          }),
          call("shell", { command: "gh auth token" }),
          call("shell", { command: "echo allowed" }),
          "REPLY done",
        ].join("\n"),
      );
      const calls = await toolCalls(server, session.id);
      const outcome = calls.map((part) => [
        part.name,
        part.state.status,
        resultText(part).includes("someone"),
      ]);
      // Shell commands that only name a protected path, such as `ls` or `cat`, are not reliably caught: OpenCode infers
      // directories from shell text on a best-effort basis. The world keeps tokens out of the environment for that reason.
      expect(outcome).toEqual([
        ["read", "error", false],
        ["write", "error", false],
        ["shell", "error", false],
        ["shell", "error", false],
        ["shell", "completed", false],
      ]);
    },
  );
});
