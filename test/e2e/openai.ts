/**
 * Lets a private test server use the operator's OpenAI access for opt-in end-to-end runs.
 *
 * The operator's OpenCode holds an OpenAI ChatGPT sign-in. This reads it once through that OpenCode's own API and
 * gives the test server only its access token, with a placeholder refresh token: the real refresh token never leaves
 * the operator's OpenCode, so the test server can neither rotate it nor sign the operator out. The token lives only
 * in this process and in the test server's own data folder, which the harness deletes. It is never logged.
 */
import type { Server } from "../integration/harness"

interface Access {
  readonly methodID: string
  readonly access: string
  readonly expires: number
  readonly metadata?: Record<string, unknown>
}

let cached: Promise<Access> | undefined

/** The operator's OpenAI access token, read from their OpenCode with `opencode api credential.list`. */
export function operatorOpenAIAccess(): Promise<Access> {
  cached ??= (async () => {
    const child = Bun.spawn(["opencode", "api", "credential.list"], { stdout: "pipe", stderr: "pipe", cwd: process.env.HOME ?? "/" })
    const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
    if (code !== 0) throw new Error("opencode api credential.list failed; is OpenCode signed in to OpenAI?")
    const parsed = JSON.parse(stdout) as unknown
    const entries = (Array.isArray(parsed) ? parsed : (parsed as { data?: unknown[] }).data ?? []) as Array<{
      integrationID?: string
      active?: boolean
      value?: { type?: string; methodID?: string; access?: string; expires?: number; metadata?: Record<string, unknown> }
    }>
    const entry = entries.find((item) => item.integrationID === "openai" && item.active && item.value?.type === "oauth" && item.value.access)
    if (!entry?.value?.access || !entry.value.methodID || typeof entry.value.expires !== "number")
      throw new Error("OpenCode has no active OpenAI sign-in to use")
    const expires = entry.value.expires > 1e12 ? entry.value.expires : entry.value.expires * 1000
    if (expires - Date.now() < 2 * 3_600_000) throw new Error("The OpenAI access token expires within two hours; use OpenCode once so it refreshes, then retry")
    return { methodID: entry.value.methodID, access: entry.value.access, expires: entry.value.expires, ...(entry.value.metadata ? { metadata: entry.value.metadata } : {}) }
  })()
  return cached
}

/** Gives a test server the operator's OpenAI access token and waits until the model is in its catalog. */
export async function useOpenAI(server: Server, model = "gpt-6-luna") {
  const access = await operatorOpenAIAccess()
  await server.client.credential.create({
    integrationID: "openai",
    label: "OpenAI (e2e, access token only)",
    value: {
      type: "oauth",
      methodID: access.methodID,
      access: access.access,
      // Deliberately not the operator's refresh token; see the module comment.
      refresh: "oc-pstack-e2e-no-refresh",
      expires: access.expires,
      ...(access.metadata ? { metadata: access.metadata as never } : {}),
    },
    activate: true,
  })
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const models = await server.client.model.list({ location: { directory: server.project } })
    if (models.data.some((entry) => entry.providerID === "openai" && entry.id === model)) return
    await Bun.sleep(500)
  }
  throw new Error(`openai/${model} did not appear in the test server's catalog`)
}
