/** In-memory stand-ins for the parts of the plugin context the unit tests exercise. */
import type { Ctx } from "../../plugins/pstack/src/run-state.js"

type Json = Parameters<Ctx["storage"]["set"]>[1]

/** `ctx.storage`: ordered keys, prefix scans with paging, values copied in and out like JSON storage. */
export class MemoryStorage {
  readonly data = new Map<string, Json>()
  async get(key: string) {
    const value = this.data.get(key)
    return value === undefined ? undefined : (structuredClone(value) as Json)
  }
  async set(key: string, value: Json) {
    this.data.set(key, structuredClone(value) as Json)
  }
  async remove(key: string) {
    this.data.delete(key)
  }
  async scan(options: { readonly prefix: string; readonly after?: string; readonly limit?: number }) {
    const limit = options.limit ?? 100
    const keys = [...this.data.keys()]
      .filter((key) => key.startsWith(options.prefix) && (options.after === undefined || key > options.after))
      .toSorted()
    const page = keys.slice(0, limit)
    return {
      entries: page.map((key) => ({ key, value: structuredClone(this.data.get(key)) as Json })),
      ...(keys.length > limit ? { next: page.at(-1)! } : {}),
    }
  }
}

export interface FakeSession {
  readonly id: string
  readonly parentID?: string
  readonly metadata?: Record<string, unknown>
  readonly location?: { readonly directory: string }
  readonly model?: { readonly providerID: string; readonly id: string; readonly variant?: string }
}

export interface FakeMessage {
  readonly type: string
  readonly text?: string
  readonly metadata?: Record<string, unknown>
  readonly content?: ReadonlyArray<{ readonly type: string }>
}

/** A context whose sessions, transcripts, goals and automations the test controls, recording what the plugin sends. */
export function fakeCtx(options: {
  readonly storage?: MemoryStorage
  readonly sessions?: readonly FakeSession[]
  readonly messages?: Record<string, FakeMessage[]>
  readonly goals?: Record<string, { readonly status: string }>
  readonly automations?: Array<{
    readonly id: string
    readonly sessionID?: string
    readonly trigger?: { readonly type: string }
    readonly action?: { readonly type: string; readonly to: { readonly session: string } }
  }>
}) {
  const sessions = new Map((options.sessions ?? []).map((session) => [session.id, session]))
  const messages = options.messages ?? {}
  const automations = options.automations ?? []
  const synthetic: Array<{ sessionID: string; text: string; metadata?: Record<string, unknown> }> = []
  const deleted: string[] = []
  const ctx = {
    storage: options.storage ?? new MemoryStorage(),
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        const session = sessions.get(sessionID)
        if (!session)
          throw Object.assign(new Error(`Session not found: ${sessionID}`), {
            _tag: "SessionNotFoundError",
            sessionID,
          })
        return session
      },
      context: async ({ sessionID }: { sessionID: string }) => messages[sessionID] ?? [],
      synthetic: async (input: { sessionID: string; text: string; metadata?: Record<string, unknown> }) => {
        synthetic.push(input)
        ;(messages[input.sessionID] ??= []).push({
          type: "synthetic",
          text: input.text,
          ...(input.metadata ? { metadata: input.metadata } : {}),
        })
      },
    },
    rpc: () => ({
      get: async ({ sessionID }: { sessionID: string }) => options.goals?.[sessionID] ?? null,
    }),
    experimental: {
      automation: {
        list: async ({ sessionID }: { sessionID?: string }) =>
          automations.filter((automation) => sessionID === undefined || automation.sessionID === sessionID),
        delete: async ({ automationID }: { automationID: string }) => {
          deleted.push(automationID)
          const index = automations.findIndex((automation) => automation.id === automationID)
          if (index !== -1) automations.splice(index, 1)
        },
      },
    },
  }
  return { ctx: ctx as unknown as Ctx, sessions, messages, synthetic, deleted, automations }
}
