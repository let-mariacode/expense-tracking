import { UnrecoverableError, type ConnectionOptions, type Job, type JobsOptions } from "bullmq";
import type { Logger } from "pino";
import type { z } from "zod";
import { serializeError } from "../../shared/logging/errors.js";

/**
 * Job conventions (see docs/phase-0-foundations.md, Background jobs):
 *
 * - Every job has a Zod schema for its data. Data that fails validation is a
 *   permanent error: the job fails at once and is not retried.
 * - Handlers must be idempotent: a job can run more than once (retries,
 *   a worker that dies mid-job and gets its lock taken over).
 * - Transient errors (network, database, provider 5xx) are thrown as usual and
 *   retried with exponential backoff, DEFAULT_JOB_OPTIONS.attempts in total.
 *   Throw UnrecoverableError (or PermanentJobError) for errors a retry
 *   cannot fix.
 * - Job data must not hold secrets or personal data (bank tokens, passwords,
 *   statement contents): it is stored in Redis and visible to anyone with
 *   Redis access. Pass record ids and load the rest inside the handler.
 * - Logs name the queue, job name, id and attempt, never the job data.
 */

/** Queue names. One queue per kind of workload, so slow work cannot starve the rest. */
export const QUEUES = {
  /** Periodic housekeeping (token cleanup, retention jobs). */
  maintenance: "maintenance",
  /** Exchange-rate fetching: slow, depends on an external provider. */
  rates: "exchange-rates",
  /** Parsing and importing uploaded statements: CPU and database heavy, one job per upload. */
  imports: "statement-import",
  /** Bank synchronization: paced by the provider's rate limit. */
  monobank: "monobank-sync",
  /** Automatic categorization: may wait on a language model. */
  categorization: "categorization",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/**
 * Defaults for every job: 5 attempts with exponential backoff (30 s, 1 min,
 * 2 min, 4 min). Completed jobs are kept for a day (at most 1000), failed
 * jobs for 14 days so they can be inspected.
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: { age: 14 * 24 * 60 * 60 },
};

/** Connection settings for BullMQ. It opens and manages its own ioredis connections. */
export function bullmqConnection(redisUrl: string): ConnectionOptions {
  return { url: redisUrl };
}

/** An error that retrying cannot fix. The job fails immediately. */
export class PermanentJobError extends UnrecoverableError {
  constructor(message: string) {
    super(message);

    this.name = "PermanentJobError";
  }
}

export interface JobContext {
  /** Child logger bound to the queue, job name, id and attempt. */
  logger: Logger;
  jobId: string | undefined;
  attempt: number;
}

export interface JobDefinition<Data, Result> {
  name: string;
  schema: z.ZodType<Data>;
  handle(data: Data, context: JobContext): Promise<Result>;
}

/** A job definition with its data type erased, so different jobs fit in one list. */
export interface RegisteredJob {
  name: string;
  run(data: unknown, context: JobContext): Promise<unknown>;
}

/** Wraps a handler with data validation. Invalid data is a permanent failure. */
export function defineJob<Data, Result>(definition: JobDefinition<Data, Result>): RegisteredJob {
  return {
    name: definition.name,

    async run(data, context) {
      const parsed = definition.schema.safeParse(data);

      if (!parsed.success) {
        // Only paths and messages, never the data itself.
        const problems = parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("; ");

        throw new PermanentJobError(`Invalid job data for ${definition.name}: ${problems}`);
      }

      return definition.handle(parsed.data, context);
    },
  };
}

/**
 * Builds a BullMQ processor that dispatches on the job name. An unknown job
 * name fails permanently (it would never succeed on retry).
 */
export function createJobProcessor(
  queueName: string,
  jobs: readonly RegisteredJob[],
  logger: Logger,
): (job: Job) => Promise<unknown> {
  const byName = new Map(jobs.map((job) => [job.name, job]));

  if (byName.size !== jobs.length) throw new Error(`Duplicate job names in queue ${queueName}`);

  return async (job) => {
    const definition = byName.get(job.name);

    if (!definition) throw new PermanentJobError(`No handler for job ${job.name} in ${queueName}`);

    const attempt = job.attemptsMade + 1;
    const context: JobContext = {
      logger: logger.child({ queue: queueName, job: job.name, jobId: job.id, attempt }),
      jobId: job.id,
      attempt,
    };

    return definition.run(job.data, context);
  };
}

/** True when no retry follows: the attempts are used up or the error is permanent. */
export function isFinalFailure(
  job: Pick<Job, "attemptsMade" | "opts"> | undefined,
  err: Error,
): boolean {
  const maxAttempts = job?.opts.attempts ?? 1;

  return err instanceof UnrecoverableError || (job?.attemptsMade ?? 0) >= maxAttempts;
}

/**
 * Logs a failed attempt. `final` is true when no retry follows: the attempts
 * are used up or the error is permanent. Only the error message is logged;
 * stack traces of permanent validation errors add nothing.
 */
export function logJobFailure(
  logger: Logger,
  queueName: string,
  job: Pick<Job, "id" | "name" | "attemptsMade" | "opts"> | undefined,
  err: Error,
): void {
  const maxAttempts = job?.opts.attempts ?? 1;
  const final = isFinalFailure(job, err);

  const fields = {
    queue: queueName,
    job: job?.name,
    jobId: job?.id,
    attemptsMade: job?.attemptsMade,
    maxAttempts,
    final,
    // Query parameters are cut out of the message and stack (see shared/logging/errors.ts).
    err: serializeError(err),
  };

  if (final) {
    // `alert` is a stable key for log-based alerting (a log shipper rule can match it).
    logger.error({ ...fields, alert: "job_failed" }, "Job failed permanently");
  } else {
    logger.warn(fields, "Job attempt failed; will retry");
  }
}
