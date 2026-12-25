import { UnrecoverableError, type Job } from "bullmq";
import type { Logger } from "pino";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createLogger } from "../../app/logger.js";

import {
  createJobProcessor,
  DEFAULT_JOB_OPTIONS,
  defineJob,
  logJobFailure,
  PermanentJobError,
  type JobContext,
} from "./jobs.js";

type LogFn = (fields: object, message?: string) => void;

function fakeLogger() {
  const logger = {
    info: vi.fn<LogFn>(),
    warn: vi.fn<LogFn>(),
    error: vi.fn<LogFn>(),
    child: vi.fn<(bindings: object) => unknown>(),
  };

  logger.child.mockReturnValue(logger);

  return logger;
}

function fakeJob(fields: Partial<Job>): Job {
  return {
    id: "1",
    name: "demo",
    data: {},
    attemptsMade: 0,
    opts: { attempts: 3 },
    ...fields,
  } as Job;
}

const context = (): JobContext => ({
  logger: fakeLogger() as unknown as Logger,
  jobId: "1",
  attempt: 1,
});

describe("DEFAULT_JOB_OPTIONS", () => {
  it("retries with exponential backoff and keeps failed jobs for inspection", () => {
    expect(DEFAULT_JOB_OPTIONS).toMatchObject({
      attempts: 5,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnFail: { age: 14 * 24 * 60 * 60 },
    });
  });
});

describe("defineJob", () => {
  const job = defineJob({
    name: "demo",
    schema: z.object({ walletId: z.uuid() }).strict(),
    handle: async (data) => ({ handled: data.walletId }),
  });

  it("passes validated data to the handler", async () => {
    const walletId = "7d1f4c63-2f9a-4c55-9a3e-0c6c1f0b8a11";

    expect(await job.run({ walletId }, context())).toEqual({ handled: walletId });
  });

  it("fails permanently on invalid data, without echoing the data", async () => {
    const run = job.run({ walletId: "secret-value", extra: 1 }, context());

    await expect(run).rejects.toBeInstanceOf(PermanentJobError);
    await expect(run).rejects.toBeInstanceOf(UnrecoverableError);
    await expect(run).rejects.toThrow(/Invalid job data for demo/);
    await expect(run).rejects.not.toThrow(/secret-value/);
  });
});

describe("createJobProcessor", () => {
  it("dispatches on the job name with a bound child logger", async () => {
    const logger = fakeLogger();

    const handle = vi.fn<(data: object, context: JobContext) => Promise<string>>(
      async () => "done",
    );

    const processor = createJobProcessor(
      "maintenance",
      [defineJob({ name: "demo", schema: z.object({}), handle })],
      logger as unknown as Logger,
    );

    expect(await processor(fakeJob({ name: "demo", attemptsMade: 2 }))).toBe("done");

    expect(logger.child).toHaveBeenCalledWith({
      queue: "maintenance",
      job: "demo",
      jobId: "1",
      attempt: 3,
    });

    expect(handle).toHaveBeenCalledWith({}, expect.objectContaining({ attempt: 3, jobId: "1" }));
  });

  it("fails permanently for an unknown job name", async () => {
    const processor = createJobProcessor("maintenance", [], fakeLogger() as unknown as Logger);

    await expect(processor(fakeJob({ name: "nope" }))).rejects.toBeInstanceOf(PermanentJobError);
  });

  it("rejects duplicate job names", () => {
    const job = defineJob({ name: "demo", schema: z.object({}), handle: async () => null });

    expect(() =>
      createJobProcessor("maintenance", [job, job], fakeLogger() as unknown as Logger),
    ).toThrow(/Duplicate/);
  });
});

describe("logJobFailure", () => {
  it("warns while retries remain", () => {
    const logger = fakeLogger();

    logJobFailure(
      logger as unknown as Logger,
      "maintenance",
      fakeJob({ attemptsMade: 1 }),
      new Error("timeout"),
    );

    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ final: false, attemptsMade: 1, maxAttempts: 3 }),
      "Job attempt failed; will retry",
    );

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs an error once the attempts are used up", () => {
    const logger = fakeLogger();

    logJobFailure(
      logger as unknown as Logger,
      "maintenance",
      fakeJob({ attemptsMade: 3 }),
      new Error("timeout"),
    );

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ final: true }),
      "Job failed permanently",
    );
  });

  it("treats permanent errors as final on the first attempt, and logs why", () => {
    const written: string[] = [];

    const logger = createLogger({
      name: "test",
      destination: { write: (line: string) => written.push(line) },
    });

    logJobFailure(
      logger,
      "maintenance",
      fakeJob({ attemptsMade: 1 }),
      new PermanentJobError("bad data"),
    );

    expect(JSON.parse(written[0] ?? "{}")).toMatchObject({
      final: true,
      alert: "job_failed",
      err: { type: "PermanentJobError", message: "bad data" },
    });
  });

  it("never logs job data", () => {
    const logger = fakeLogger();

    logJobFailure(
      logger as unknown as Logger,
      "maintenance",
      fakeJob({ data: { token: "secret" }, attemptsMade: 3 }),
      new Error("x"),
    );

    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("secret");
  });
});
