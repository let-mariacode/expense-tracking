import type { MonobankConfig } from "../../../app/config/env.js";
import type { MonobankClient } from "./client.js";
import { createFakeMonobankClient } from "./fake-client.js";
import { createHttpMonobankClient } from "./http-client.js";
import { createTokenCipher, parseTokenKeys, type TokenCipher } from "./token-cipher.js";

export interface MonobankSetup {
  client: MonobankClient;
  cipher: TokenCipher;
  publicBaseUrl: string | undefined;
}

/** Undefined (the integration is off) when disabled or without an encryption key. */
export function createMonobankSetup(config: MonobankConfig): MonobankSetup | undefined {
  if (config.mode === "disabled" || !config.tokenKeys) return undefined;

  return {
    client: config.mode === "live" ? createHttpMonobankClient() : createFakeMonobankClient(),
    cipher: createTokenCipher(parseTokenKeys(config.tokenKeys)),
    publicBaseUrl: config.publicBaseUrl,
  };
}
