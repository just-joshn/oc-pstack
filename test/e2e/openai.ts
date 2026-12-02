/** Credentials enter only the private test server through its client, never the model's shell or a live service. */
import { readFile } from "node:fs/promises"
import type { CredentialValue } from "@opencode/client"

let cached: Promise<CredentialValue> | undefined

export function testOpenAICredential(): Promise<CredentialValue> {
  cached ??= (async () => {
    if (process.env.OPENAI_API_KEY) return { type: "key", key: process.env.OPENAI_API_KEY }
    const file = process.env.OC_PSTACK_E2E_OPENAI_ACCESS_FILE
    if (!file)
      throw new Error("Set OPENAI_API_KEY or OC_PSTACK_E2E_OPENAI_ACCESS_FILE for the private OpenCode test servers.")
    const value = JSON.parse(await readFile(file, "utf8")) as Partial<Extract<CredentialValue, { type: "oauth" }>>
    if (
      !value ||
      typeof value.methodID !== "string" ||
      typeof value.access !== "string" ||
      !value.access ||
      typeof value.expires !== "number" ||
      !Number.isFinite(value.expires)
    )
      throw new Error("The access file must supply methodID, access and expires.")
    const expires = value.expires > 1e12 ? value.expires : value.expires * 1000
    if (expires - Date.now() < 2 * 3_600_000)
      throw new Error("The supplied OpenAI access token expires within two hours.")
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
