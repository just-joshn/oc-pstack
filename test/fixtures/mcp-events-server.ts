/**
 * A local stdio MCP server speaking the 2026-07-28 protocol with the draft MCP Events extension, as OpenCode 2.4.3
 * consumes it (its `packages/core/test/mcp/events.test.ts` fixture over stdio).
 *
 * It offers `job.finished` for push delivery and `job.polled` for poll only. The test drives it through two files:
 *
 *   MCP_EVENTS_OUTBOX   JSON lines the test appends, one event each: {"name", "eventId", "data"}. Each is sent on every
 *                       open stream for that name, with a cursor, and kept so a stream can resume from its cursor.
 *   MCP_EVENTS_LOG      JSON lines this server appends: every request and notification it receives.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const outbox = process.env["MCP_EVENTS_OUTBOX"] ?? "";
const logFile = process.env["MCP_EVENTS_LOG"] ?? "";
const SUBSCRIPTION = "io.modelcontextprotocol/subscriptionId";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is Id =>
  typeof value === "string" || typeof value === "number";

type Id = string | number;
interface Message {
  readonly jsonrpc: "2.0";
  readonly id?: Id;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
}

const log = (entry: Record<string, unknown>) => {
  if (logFile)
    appendFileSync(
      logFile,
      `${JSON.stringify({ at: Date.now(), ...entry })}\n`,
    );
};
const send = (message: Record<string, unknown>) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const reply = (id: Id, result: Record<string, unknown>) =>
  send({ id, result: { resultType: "complete", ...result } });
const fail = (id: Id, code: number, message: string) =>
  send({ id, error: { code, message } });
const notify = (
  method: string,
  subscription: Id,
  params: Record<string, unknown>,
) =>
  send({
    method,
    params: { ...params, _meta: { [SUBSCRIPTION]: subscription } },
  });

const TYPES = [
  {
    name: "job.finished",
    description: "A build job finished.",
    delivery: ["push"],
    inputSchema: { type: "object", properties: { job: { type: "string" } } },
    payloadSchema: {
      type: "object",
      properties: { job: { type: "string" }, status: { type: "string" } },
    },
  },
  {
    name: "job.polled",
    description: "Poll-only job status.",
    delivery: ["poll"],
    inputSchema: { type: "object" },
    payloadSchema: { type: "object" },
  },
];

interface Emitted {
  readonly name: string;
  readonly eventId: string;
  readonly timestamp: string;
  readonly data: unknown;
  readonly cursor: string;
}

const emitted: Emitted[] = [];
const streams = new Map<Id, { readonly name: string }>();

function deliver(event: Emitted) {
  for (const [id, stream] of streams)
    if (stream.name === event.name)
      notify("notifications/events/event", id, { ...event });
}

let consumed = 0;
setInterval(() => {
  if (!outbox || !existsSync(outbox)) return;
  const lines = readFileSync(outbox, "utf8").split("\n").filter(Boolean);
  for (const line of lines.slice(consumed)) {
    const entry: unknown = JSON.parse(line);
    if (
      !isRecord(entry) ||
      typeof entry["name"] !== "string" ||
      typeof entry["eventId"] !== "string"
    )
      throw new Error(`The outbox line is not an event: ${line}`);
    const event = {
      name: entry["name"],
      eventId: entry["eventId"],
      timestamp: new Date().toISOString(),
      data: entry["data"] ?? {},
      cursor: `c${String(emitted.length + 1)}`,
    };
    emitted.push(event);
    log({ emitted: event.eventId });
    deliver(event);
  }
  consumed = lines.length;
}, 100);

// Heartbeats well inside the granted interval, so the client never times a stream out.
setInterval(() => {
  for (const id of streams.keys())
    notify("notifications/events/heartbeat", id, {
      cursor: `c${String(emitted.length)}`,
    });
}, 5_000);

function handle(message: Message) {
  const params = { ...message.params };
  delete params["_meta"];
  log({
    method: message.method,
    ...(message.id !== undefined ? { id: message.id } : {}),
    params,
  });
  if (message.method === "notifications/cancelled") {
    if (isId(params["requestId"])) streams.delete(params["requestId"]);
    return;
  }
  if (message.id === undefined || message.method === undefined) return;
  const id = message.id;
  switch (message.method) {
    case "server/discover":
      return reply(id, {
        _meta: {
          "io.modelcontextprotocol/serverInfo": {
            name: "jobs",
            version: "1.0.0",
          },
        },
        supportedVersions: ["2026-07-28"],
        capabilities: {
          tools: { listChanged: false },
          extensions: {
            "io.modelcontextprotocol/events": { listChanged: true },
          },
        },
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: [], ttlMs: 60_000, cacheScope: "private" });
    case "events/list":
      return reply(id, { events: TYPES });
    case "subscriptions/listen":
      // Held open: the client relists event types when told the list changed.
      return notify("notifications/subscriptions/acknowledged", id, {
        notifications: params["notifications"],
      });
    case "events/stream": {
      const name = String(params["name"]);
      if (
        !TYPES.some(
          (type) => type.name === name && type.delivery.includes("push"),
        )
      )
        return fail(id, -32602, `No push event ${name}`);
      streams.set(id, { name });
      const from =
        typeof params["cursor"] === "string"
          ? Number(params["cursor"].slice(1))
          : emitted.length;
      notify("notifications/events/active", id, {
        cursor:
          typeof params["cursor"] === "string"
            ? params["cursor"]
            : `c${String(emitted.length)}`,
        truncated: false,
        heartbeatMs: 30_000,
      });
      for (const event of emitted.slice(from))
        if (event.name === name)
          notify("notifications/events/event", id, { ...event });
      return;
    }
    default:
      return fail(id, -32601, `Method not found: ${message.method}`);
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      const value: unknown = JSON.parse(line);
      if (!isRecord(value) || value["jsonrpc"] !== "2.0")
        throw new Error(`The request is not a JSON-RPC message: ${line}`);
      const id = value["id"];
      const method = value["method"];
      const params = value["params"];
      handle({
        jsonrpc: "2.0",
        ...(isId(id) ? { id } : {}),
        ...(typeof method === "string" ? { method } : {}),
        ...(isRecord(params) ? { params } : {}),
      });
    }
    newline = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => process.exit(0));
log({ started: true });
