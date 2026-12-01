/**
 * Optional read-only status contract (spec section 30). Clients and other plugins import it from `oc-pstack/rpc`
 * without loading the server part, and call `status` through `client.rpc(PstackRpc)`. The server owns every record;
 * nothing here can change a run, approve a merge or decide a run's acceptance predicate.
 *
 * OpenCode serves plugin RPC per location, so pass the session's location:
 * `client.rpc(PstackRpc).status({ sessionID }, { location: { directory } })`. Without it the call goes to the server's
 * default location, which under a managed background service has no pstack instance ("RPC is unavailable").
 */
import { Rpc } from "@opencode/plugin/rpc"

const nullableObject = { type: ["object", "null"] } as const
const objects = { type: "array", items: { type: "object" } } as const

export const PstackRpc = Rpc.define({
  id: "oc-pstack",
  methods: {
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
        required: ["mode", "run", "workers", "automations", "verdicts", "grants", "collisions"],
        additionalProperties: false,
      },
    },
  },
  events: {},
})
