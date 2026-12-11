import type { Logger } from "pino";
import { safeErrorText } from "../../shared/logging/errors.js";

/**
 * A job that will not be retried again. It carries no job data (which may be
 * personal) and an error message cleaned of query parameters.
 */
export interface JobAlert {
  queue: string;
  job: string;
  jobId: string | undefined;
  attemptsMade: number;
  maxAttempts: number;
  /** True when the error is one a retry cannot fix. */
  permanent: boolean;
  error: string;
  at: string;
}

/** Delivers an alert somewhere a person looks. It must never throw into the worker. */
export type AlertSink = (alert: JobAlert) => Promise<void>;

const WEBHOOK_TIMEOUT_MS = 5000;

/**
 * Posts the alert as JSON to a webhook (Slack, Discord, ntfy, a small relay).
 * `text` is a ready-to-read line for services that show only that field. The
 * URL is a secret of its own and is never logged. A failed delivery is logged
 * as a warning and does not affect the job.
 */
export function createWebhookAlertSink(
  url: string,
  logger: Pick<Logger, "warn">,
  fetchImpl: typeof fetch = fetch,
): AlertSink {
  return async (alert) => {
    const text = `Job ${alert.queue}/${alert.job} failed permanently after ${alert.attemptsMade} attempt(s): ${alert.error}`;

    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, content: text, ...alert }),
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });

      if (!response.ok) {
        logger.warn({ status: response.status }, "Alert webhook answered with an error");
      }
    } catch (err) {
      logger.warn(
        { err: { message: safeErrorText((err as Error).message) } },
        "Alert delivery failed",
      );
    }
  };
}

export function toJobAlert(input: {
  queue: string;
  job: string | undefined;
  jobId: string | undefined;
  attemptsMade: number;
  maxAttempts: number;
  permanent: boolean;
  error: Error;
  at: Date;
}): JobAlert {
  return {
    queue: input.queue,
    job: input.job ?? "unknown",
    jobId: input.jobId,
    attemptsMade: input.attemptsMade,
    maxAttempts: input.maxAttempts,
    permanent: input.permanent,
    error: safeErrorText(input.error.message, 300),
    at: input.at.toISOString(),
  };
}
