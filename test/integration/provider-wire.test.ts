import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { probeText, warmLocation } from "../e2e/model.js";
import { startServer } from "./harness.js";

test("the Opus Fast probe observes the request and the speed returned by the provider", async () => {
  const ref = {
    providerID: "anthropic",
    id: "claude-opus-5-5-fast",
    variant: "xhigh",
  };
  const underlyingModel = "claude-opus-5-5";
  const provider = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as {
        messages: unknown;
        speed?: string;
        output_config?: { effort?: string };
      };
      const nonce = JSON.stringify(body.messages).match(
        /ready-[a-f0-9]{8}/,
      )?.[0];
      if (
        !nonce ||
        body.speed !== "fast" ||
        body.output_config?.effort !== "xhigh"
      )
        return new Response("Unexpected probe", { status: 400 });
      // A 200 response can still be standard speed. Preserve that evidence independently of the request.
      const usage = { input_tokens: 5, output_tokens: 8, speed: "standard" };
      const frames = [
        {
          type: "message_start",
          message: {
            type: "message",
            id: "msg_test",
            role: "assistant",
            model: underlyingModel,
            content: [],
            usage,
          },
        },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: nonce },
        },
        { type: "content_block_stop", index: 0 },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn", stop_sequence: null },
          usage,
        },
        { type: "message_stop" },
      ];
      return new Response(
        frames
          .map(
            (frame) =>
              `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`,
          )
          .join(""),
        {
          headers: { "content-type": "text/event-stream" },
        },
      );
    },
  });
  try {
    const server = await startServer({
      model: `${ref.providerID}/${ref.id}`,
      plugin: path.join(import.meta.dir, "../e2e/provider-probe"),
      env: (root) => ({
        OC_PSTACK_E2E_PROVIDER_WIRE: path.join(root, "provider-wire.jsonl"),
      }),
      config: {
        providers: {
          anthropic: {
            package: "@opencode/ai/providers/anthropic",
            settings: {
              baseURL: new URL("/v1", provider.url).href,
              apiKey: "fixture",
            },
            models: {
              [ref.id]: {
                modelID: underlyingModel,
                name: "Opus Fast fixture",
                body: { speed: "fast" },
                variants: [
                  { id: ref.variant, settings: { effort: ref.variant } },
                ],
              },
            },
          },
        },
      },
    });
    try {
      await warmLocation(server);
      expect((await probeText(server, ref)).tokens.output).toBe(8);
      const log = await readFile(
        path.join(server.root, "provider-wire.jsonl"),
        "utf8",
      );
      expect(
        log
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line)),
      ).toEqual([
        {
          kind: "request",
          ref: "anthropic/claude-opus-5-5-fast#xhigh",
          model: underlyingModel,
          effort: "xhigh",
          speed: "fast",
        },
        {
          kind: "response",
          ref: "anthropic/claude-opus-5-5-fast#xhigh",
          status: 200,
          speeds: ["standard"],
        },
      ]);
    } finally {
      await server.stop();
    }
  } finally {
    await provider.stop(true);
  }
}, 60_000);
