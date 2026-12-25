import { UnrecoverableError, type ConnectionOptions, type Job, type JobsOptions } from "bullmq";
import type { Logger } from "pino";
import type { z } from "zod";

export const QUEUES = {
  maintenance: "maintenance",
  rates: "exchange-rates",
  imports: "statement-import",
  monobank: "monobank-sync",
  categorization: "categorization",
  mail: "mail",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: { age: 14 * 24 * 60 * 60 },
};

export function bullmqConnection(redisUrl: string): ConnectionOptions {
  return { url: redisUrl };
}

export class PermanentJobError extends UnrecoverableError {
  constructor(message: string) {
    super(message);

    this.name = "PermanentJobError";
  }
}

export interface JobContext {
  logger: Logger;
  jobId: string | undefined;
  attempt: number;
}

export interface JobDefinition<Data, Result> {
  name: string;
  schema: z.ZodType<Data>;
  handle(data: Data, context: JobContext): Promise<Result>;
}

export interface RegisteredJob {
  name: string;
  run(data: unknown, context: JobContext): Promise<unknown>;
}

export function defineJob<Data, Result>(definition: JobDefinition<Data, Result>): RegisteredJob {
  return {
    name: definition.name,

    async run(data, context) {
      const parsed = definition.schema.safeParse(data);

      if (!parsed.success) {
        const problems = parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
          .join("; ");

        throw new PermanentJobError(`Invalid job data for ${definition.name}: ${problems}`);
      }

      return definition.handle(parsed.data, context);
    },
  };
}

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

export function isFinalFailure(
  job: Pick<Job, "attemptsMade" | "opts"> | undefined,
  err: Error,
): boolean {
  const maxAttempts = job?.opts.attempts ?? 1;

  return err instanceof UnrecoverableError || (job?.attemptsMade ?? 0) >= maxAttempts;
}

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
    // Serialized by the logger; doing it here too would leave only "[object Object]".
    err,
  };

  if (final) {
    logger.error({ ...fields, alert: "job_failed" }, "Job failed permanently");
  } else {
    logger.warn(fields, "Job attempt failed; will retry");
  }
}
