/** Credentials enter only the private test server through its client, never the model's shell or a live service. */
import { readFile } from "node:fs/promises"
import type { CredentialValue } from "@opencode/client"
import type { Server } from "../integration/harness"

let cached: Promise<CredentialValue> | undefined

export function testOpenAICredential(): Promise<CredentialValue> {
  cached ??= (async () => {
    if (process.env.OPENAI_API_KEY) return { type: "key", key: process.env.OPENAI_API_KEY }
    const file = process.env.OC_PSTACK_E2E_OPENAI_ACCESS_FILE
    if (!file) throw new Error("Set OPENAI_API_KEY or OC_PSTACK_E2E_OPENAI_ACCESS_FILE for the private OpenCode test servers.")
    const value = JSON.parse(await readFile(file, "utf8")) as Partial<Extract<CredentialValue, { type: "oauth" }>>
    if (!value || typeof value.methodID !== "string" || typeof value.access !== "string" || typeof value.expires !== "number")
      throw new Error("The access file must supply methodID, access and expires.")
    const expires = value.expires > 1e12 ? value.expires : value.expires * 1000
    if (expires - Date.now() < 2 * 3_600_000) throw new Error("The supplied OpenAI access token expires within two hours.")
    return {
      type: "oauth",
      methodID: value.methodID,
      access: value.access,
      refresh: "oc-pstack-e2e-no-refresh",
      expires: value.expires,
      ...(value.metadata ? { metadata: value.metadata } : {}),
    }
  })()
  return cached
}

/** Installs the supplied credential in a disposable test server and checks its catalog. */
export async function useOpenAI(server: Server, model = "gpt-6-luna") {
  await server.client.credential.create({
    integrationID: "openai",
    label: "OpenAI (e2e)",
    value: await testOpenAICredential(),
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
