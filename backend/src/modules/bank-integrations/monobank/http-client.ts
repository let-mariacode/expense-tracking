import type { z } from "zod";
import { clientInfoSchema, MonobankError, statementSchema, type MonobankClient } from "./client.js";

export interface HttpMonobankOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * The real Personal API. Used only with MONOBANK_MODE=live; it has been tested
 * against mocked responses only, never against the bank.
 */
export function createHttpMonobankClient(options: HttpMonobankOptions = {}): MonobankClient {
  const baseUrl = options.baseUrl ?? "https://api.monobank.ua";
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function call(token: string, path: string, body?: object): Promise<Response> {
    let response: Response;

    try {
      response = await doFetch(`${baseUrl}${path}`, {
        method: body ? "POST" : "GET",
        headers: { "X-Token": token, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new MonobankError("unavailable", "Monobank could not be reached");
    }

    if (response.status === 401 || response.status === 403) {
      throw new MonobankError("invalid_token", "Monobank refused the token");
    }

    if (response.status === 429) {
      throw new MonobankError("rate_limited", "Monobank asked to slow down");
    }

    if (!response.ok) {
      throw new MonobankError("unavailable", `Monobank answered HTTP ${response.status}`);
    }

    return response;
  }

  async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => undefined));

    if (!parsed.success) {
      throw new MonobankError("unavailable", "Monobank answered with an unexpected format");
    }

    return parsed.data;
  }

  return {
    async getClientInfo(token) {
      return read(await call(token, "/personal/client-info"), clientInfoSchema);
    },

    async getStatement(token, { accountId, from, to }) {
      const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
      const path = `/personal/statement/${encodeURIComponent(accountId)}/${seconds(from)}/${seconds(to)}`;

      return read(await call(token, path), statementSchema);
    },

    async setWebhook(token, url) {
      await call(token, "/personal/webhook", { webHookUrl: url });
    },
  };
}
