import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { Logger } from "pino";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankIntegrations,
  type MonobankIntegrationRow,
} from "../../../infrastructure/database/schema/index.js";
import { MonobankError, STATEMENT_INTERVAL_MS, type MonobankClient } from "./client.js";
import type { TokenCipher } from "./token-cipher.js";

export const WEBHOOK_PATH = "/api/v1/webhooks/monobank";

/** How often the bank is asked which webhook it holds. */
export const WEBHOOK_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** After a failed check, ask again sooner than the normal interval. */
export const WEBHOOK_RETRY_MS = 15 * 60 * 1000;

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

export interface WebhookDeps {
  db: Database;
  client: MonobankClient;
  /** Where Monobank can reach this API. Without it no webhook is registered. */
  publicBaseUrl?: string | undefined;
  logger: Pick<Logger, "info" | "warn">;
  now?: (() => Date) | undefined;
}

/**
 * The hash is stored before the bank is told the URL, because the bank checks
 * the URL with a GET during that call. A failure is not fatal: scheduled sync
 * still works. Returns whether the bank accepted the URL.
 */
export async function registerWebhook(
  deps: WebhookDeps,
  userId: string,
  token: string,
): Promise<boolean> {
  if (!deps.publicBaseUrl) return false;

  const { db, client, logger } = deps;
  const now = () => deps.now?.() ?? new Date();
  const secret = randomBytes(32).toString("base64url");
  const mine = eq(monobankIntegrations.userId, userId);

  await db
    .update(monobankIntegrations)
    .set({ webhookSecretHash: hashSecret(secret), webhookRegisteredAt: null })
    .where(mine);

  try {
    await client.setWebhook(token, `${deps.publicBaseUrl}${WEBHOOK_PATH}/${secret}`);

    await db.update(monobankIntegrations).set({ webhookRegisteredAt: now() }).where(mine);

    return true;
  } catch (err) {
    logger.warn(
      { code: err instanceof MonobankError ? err.kind : "failed" },
      "Monobank webhook was not registered",
    );

    await db.update(monobankIntegrations).set({ webhookSecretHash: null }).where(mine);

    return false;
  }
}

/** Whether the URL the bank holds is the one this integration registered. */
export function isOurWebhook(
  heldUrl: string | undefined,
  integration: Pick<MonobankIntegrationRow, "webhookSecretHash">,
  publicBaseUrl: string,
): boolean {
  if (!heldUrl || !integration.webhookSecretHash) return false;

  const prefix = `${publicBaseUrl}${WEBHOOK_PATH}/`;

  return (
    heldUrl.startsWith(prefix) &&
    hashSecret(heldUrl.slice(prefix.length)) === integration.webhookSecretHash
  );
}

export type WebhookCheckResult = "skipped" | "ok" | "repaired" | "repair_failed" | "failed";

/**
 * The bank turns a webhook off after three failed deliveries, and the user can
 * clear it in the bank's own cabinet. Every few hours the bank is asked which
 * URL it holds; a missing or foreign one is registered again. The check takes
 * the connection's 60-second request slot, like a statement request does.
 */
export async function checkWebhook(
  deps: WebhookDeps & { cipher: TokenCipher },
  integration: { id: string },
): Promise<WebhookCheckResult> {
  if (!deps.publicBaseUrl) return "skipped";

  const { db, client, cipher, logger } = deps;
  const at = deps.now?.() ?? new Date();

  const [claimed] = await db
    .update(monobankIntegrations)
    .set({ nextStatementAt: new Date(at.getTime() + STATEMENT_INTERVAL_MS) })
    .where(
      and(
        eq(monobankIntegrations.id, integration.id),
        eq(monobankIntegrations.status, "active"),
        lte(monobankIntegrations.nextStatementAt, at),
        or(
          isNull(monobankIntegrations.webhookCheckedAt),
          lte(
            monobankIntegrations.webhookCheckedAt,
            new Date(at.getTime() - WEBHOOK_CHECK_INTERVAL_MS),
          ),
        ),
      ),
    )
    .returning();

  if (!claimed) return "skipped";

  const record = (state: MonobankIntegrationRow["webhookState"], checkedAt = at) =>
    db
      .update(monobankIntegrations)
      .set({ webhookState: state, webhookCheckedAt: checkedAt, updatedAt: sql`now()` })
      .where(eq(monobankIntegrations.id, claimed.id));

  try {
    const token = cipher.decrypt(
      {
        ciphertext: claimed.tokenCiphertext,
        nonce: claimed.tokenNonce,
        authTag: claimed.tokenAuthTag,
        keyVersion: claimed.tokenKeyVersion,
      },
      claimed.userId,
    );

    const info = await client.getClientInfo(token);

    if (isOurWebhook(info.webHookUrl, claimed, deps.publicBaseUrl)) {
      await record("ok");

      return "ok";
    }

    logger.warn({}, "Monobank holds no webhook of ours; registering it again");

    const registered = await registerWebhook(deps, claimed.userId, token);

    await record(registered ? "repaired" : "repair_failed");

    return registered ? "repaired" : "repair_failed";
  } catch (err) {
    if (err instanceof MonobankError && err.kind === "invalid_token") {
      await db
        .update(monobankIntegrations)
        .set({ status: "invalid_token" })
        .where(eq(monobankIntegrations.id, claimed.id));
    }

    // Try again sooner than the normal interval, without losing the last known state.
    await db
      .update(monobankIntegrations)
      .set({
        webhookCheckedAt: new Date(at.getTime() - WEBHOOK_CHECK_INTERVAL_MS + WEBHOOK_RETRY_MS),
      })
      .where(eq(monobankIntegrations.id, claimed.id));

    logger.warn(
      { code: err instanceof MonobankError ? err.kind : "failed" },
      "Monobank webhook check failed",
    );

    return "failed";
  }
}
