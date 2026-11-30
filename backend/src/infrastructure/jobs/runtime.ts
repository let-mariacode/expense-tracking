import { Queue, Worker, type ConnectionOptions, type RepeatOptions } from "bullmq";
import type { Logger } from "pino";
import {
  createJobProcessor,
  DEFAULT_JOB_OPTIONS,
  logJobFailure,
  type QueueName,
  type RegisteredJob,
} from "./jobs.js";

export interface QueueSettings {
  connection: ConnectionOptions;
  /** Redis key prefix. Defaults to BullMQ's "bull"; tests use their own. */
  prefix?: string;
}

export function createQueue(name: QueueName, settings: QueueSettings): Queue {
  return new Queue(name, {
    connection: settings.connection,
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
    ...(settings.prefix ? { prefix: settings.prefix } : {}),
  });
}

export function createWorker(
  name: QueueName,
  jobs: readonly RegisteredJob[],
  settings: QueueSettings & { logger: Logger; concurrency?: number },
): Worker {
  const { logger } = settings;

  const worker = new Worker(name, createJobProcessor(name, jobs, logger), {
    connection: settings.connection,
    concurrency: settings.concurrency ?? 1,
    ...(settings.prefix ? { prefix: settings.prefix } : {}),
  });

  worker.on("completed", (job) => {
    logger.info({ queue: name, job: job.name, jobId: job.id }, "Job completed");
  });

  worker.on("failed", (job, err) => logJobFailure(logger, name, job, err));

  // Connection problems and other worker-level errors (not job failures).
  worker.on("error", (err) => {
    logger.error({ queue: name, err: { message: err.message } }, "Worker error");
  });

  return worker;
}

export interface RecurringJob {
  /** Stable id: upserting with the same id replaces the schedule instead of adding one. */
  schedulerId: string;
  queue: QueueName;
  jobName: string;
  data: Record<string, unknown>;
  repeat: Omit<RepeatOptions, "key">;
}

/** Creates or updates repeatable jobs. Safe to call on every worker start. */
export async function upsertRecurringJobs(
  queues: ReadonlyMap<QueueName, Queue>,
  recurring: readonly RecurringJob[],
): Promise<void> {
  for (const job of recurring) {
    const queue = queues.get(job.queue);

    if (!queue) throw new Error(`Queue ${job.queue} is not open`);

    await queue.upsertJobScheduler(job.schedulerId, job.repeat, {
      name: job.jobName,
      data: job.data,
      opts: DEFAULT_JOB_OPTIONS,
    });
  }
}
