/**
 * Status and provisioned worker control. Clients import this contract without loading the server part, so this module
 * imports nothing from the implementation.
 * Worker control is served only at the recorded worker location to authenticated OpenCode API clients.
 *
 * OpenCode serves plugin RPC per location, so pass the session's location:
 * `client.rpc(PstackRpc).status({ sessionID }, { location: { directory } })`. Without it the call goes to the server's
 * default location, which under a managed background service has no pstack instance ("RPC is unavailable").
 */
import { Rpc } from "@opencode/plugin/rpc";
import manifest from "../package.json" with { type: "json" };

/** The upstream commit every vendored instruction comes from. */
export const UPSTREAM_REVISION = "aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb";

export const release = {
  version: manifest.version,
  upstream: UPSTREAM_REVISION,
  workerProtocol: 1,
};

const nullableObject = { type: ["object", "null"] } as const;
const objects = { type: "array", items: { type: "object" } } as const;
const strings = { type: "array", items: { type: "string" } } as const;
const worker = {
  sessionID: { type: "string" },
  runID: { type: "string" },
} as const;

export const PstackRpc = Rpc.define({
  id: "pstack",
  methods: {
    identity: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          version: { type: "string" },
          upstream: { type: "string" },
          workerProtocol: { type: "integer" },
          workerRules: { type: "string" },
        },
        required: ["version", "upstream", "workerProtocol", "workerRules"],
        additionalProperties: false,
      },
    },
    workerTree: {
      input: {
        type: "object",
        properties: worker,
        required: ["sessionID", "runID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { workers: objects, unreachable: strings },
        required: ["workers", "unreachable"],
        additionalProperties: false,
      },
    },
    controlWorker: {
      input: {
        type: "object",
        properties: {
          ...worker,
          action: { enum: ["hold", "resume"] },
          notice: { type: "string" },
        },
        required: ["sessionID", "runID", "action"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { failures: strings },
        required: ["failures"],
        additionalProperties: false,
      },
    },
    status: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          mode: nullableObject,
          run: nullableObject,
          workers: objects,
          automations: objects,
          verdicts: objects,
          grants: objects,
          collisions: { type: "object" },
        },
        required: [
          "mode",
          "run",
          "workers",
          "automations",
          "verdicts",
          "grants",
          "collisions",
        ],
        additionalProperties: false,
      },
    },
  },
  events: {},
});
