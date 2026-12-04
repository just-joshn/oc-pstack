import type { webcrypto } from "node:crypto";

declare global {
  type JsonWebKey = webcrypto.JsonWebKey;
}
