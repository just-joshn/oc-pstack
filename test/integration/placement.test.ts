import {
  after as afterAll,
  before as beforeAll,
  test,
  describe,
} from "node:test";
import { expect } from "expect";
import { realpath } from "node:fs/promises";
import { eventually, type Server, startServer } from "./harness.ts";

let server: Server;

await describe("placement", async () => {
  beforeAll(
    async () => {
      server = await startServer();
    },
    { timeout: 120_000 },
  );

  afterAll(async () => {
    await server.stop();
  });

  await test(
    "a linked child moves into a native worktree before its first prompt, with no report to the parent",
    { timeout: 90_000 },
    async () => {
      const at = { location: { directory: server.project } };
      const parent = await server.client.session.create({
        ...at,
        title: "parent",
      });
      const child = await server.client.session.create({
        parentID: parent.id,
        title: "placed child",
      });
      expect(child.parentID).toBe(parent.id);
      expect(await realpath(child.location.directory)).toBe(server.project);

      const worktree = await server.client.worktree.create({
        projectID: parent.projectID,
        name: "placement-check",
      });
      const target = await realpath(worktree.directory);
      expect(target).not.toBe(server.project);

      await server.client.session.move({
        sessionID: child.id,
        directory: target,
      });
      const moved = await eventually(async () => {
        const session = await server.client.session.get({
          sessionID: child.id,
        });
        return (await realpath(session.location.directory)) === target
          ? session
          : undefined;
      });
      expect(moved.parentID).toBe(parent.id);

      await new Promise((resolve) => setTimeout(resolve, 2_000));
      const inbox = await server.client.session.inbox.list({
        sessionID: parent.id,
      });
      const messages = await server.client.session.context({
        sessionID: parent.id,
      });
      expect(inbox).toEqual([]);
      expect(
        messages.filter((message) => message.type === "synthetic"),
      ).toEqual([]);
    },
  );
});
