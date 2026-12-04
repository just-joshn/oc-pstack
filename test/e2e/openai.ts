import { readFile } from "node:fs/promises";
import type { CredentialValue, JsonValue } from "@opencode/client";

let cached: Promise<CredentialValue> | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value === "object") return Object.values(value).every(isJsonValue);
  return false;
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

export function testOpenAICredential(): Promise<CredentialValue> {
  cached ??= (async () => {
    const key = process.env["OPENAI_API_KEY"];
    if (key !== undefined && key !== "") return { type: "key", key };
    const file = process.env["OC_PSTACK_E2E_OPENAI_ACCESS_FILE"];
    if (file === undefined || file === "")
      throw new Error(
        "Set OPENAI_API_KEY or OC_PSTACK_E2E_OPENAI_ACCESS_FILE for the private OpenCode test servers.",
      );
    const value: unknown = JSON.parse(await readFile(file, "utf8"));
    if (
      !isRecord(value) ||
      typeof value["methodID"] !== "string" ||
      typeof value["access"] !== "string" ||
      value["access"] === "" ||
      typeof value["expires"] !== "number" ||
      !Number.isFinite(value["expires"])
    )
      throw new Error(
        "The access file must supply methodID, access and expires.",
      );
    const expires =
      value["expires"] > 1e12 ? value["expires"] : value["expires"] * 1000;
    if (expires - Date.now() < 2 * 3_600_000)
      throw new Error(
        "The supplied OpenAI access token expires within two hours.",
      );
    const metadata = value["metadata"];
    return {
      type: "oauth",
      methodID: value["methodID"],
      access: value["access"],
      refresh: "oc-pstack-e2e-no-refresh",
      expires: value["expires"],
      ...(isJsonObject(metadata) ? { metadata } : {}),
    };
  })();
  return cached;
}
