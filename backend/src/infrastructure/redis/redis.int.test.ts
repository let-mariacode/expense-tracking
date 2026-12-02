import { randomUUID } from "node:crypto";
import type { Job } from "bullmq";
import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RATE_LIMIT_REDIS_NAMESPACE } from "../../app/app.js";
import { REFRESH_TOKEN_CLEANUP_JOB } from "../../modules/auth/refresh-token-cleanup.job.js";
import { TEST_DATABASE_URL, TEST_REDIS_URL } from "../../test/integration/env.js";
import { createTestApp, truncateAll } from "../../test/test-app.js";
import { RECURRING_JOBS, startWorkerApp, type WorkerApp } from "../../workers/worker-app.js";
import { createDatabase, type DatabaseConnection } from "../database/client.js";
import { bullmqConnection, QUEUES } from "../jobs/jobs.js";
import { closeRedis, createRedisClient, pingRedis, type RedisClient } from "./client.js";

const logger = pino({ level: "silent" });

let connection: DatabaseConnection;
let redis: RedisClient;

async function deleteKeys(pattern: string): Promise<void> {
  let cursor = "0";

  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 500);

    if (keys.length > 0) await redis.del(...keys);

    cursor = next;
  } while (cursor !== "0");
}

beforeAll(async () => {
  connection = createDatabase(TEST_DATABASE_URL);
  redis = createRedisClient(TEST_REDIS_URL, { connectionName: "integration-test", logger });

  if (!(await pingRedis(redis, 3_000))) {
    throw new Error("Cannot reach Redis at TEST_REDIS_URL. Start it with `docker compose up -d`.");
  }

  await truncateAll(connection.db);
});

afterAll(async () => {
  await deleteKeys(`${RATE_LIMIT_REDIS_NAMESPACE}*`);
  await closeRedis(redis);
  await connection.close();
});

function login(app: FastifyInstance) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email: "nobody@example.com", password: "whatever-password" },
  });
}

describe("auth rate limit backed by Redis", () => {
  let apps: FastifyInstance[] = [];

  beforeAll(async () => {
    await deleteKeys(`${RATE_LIMIT_REDIS_NAMESPACE}*`);

    const limit = { rateLimit: { max: 3, windowSeconds: 60 } };

    apps = [
      await createTestApp(connection.db, limit, { redis }),
      await createTestApp(connection.db, limit, { redis }),
    ];
  });

  afterAll(async () => {
    await Promise.all(apps.map((app) => app.close()));
  });

  it("shares the counter between API instances", async () => {
    const [a, b] = apps as [FastifyInstance, FastifyInstance];

    expect((await login(a)).statusCode).toBe(401);
    expect((await login(b)).statusCode).toBe(401);
    expect((await login(a)).statusCode).toBe(401);

    // Fourth request overall, sent to the other instance.
    expect((await login(b)).statusCode).toBe(429);

    const keys = await redis.keys(`${RATE_LIMIT_REDIS_NAMESPACE}*`);

    expect(keys.length).toBeGreaterThan(0);
  });

  it("reports Redis as ready", async () => {
    const res = await (apps[0] as FastifyInstance).inject({ method: "GET", url: "/health/ready" });

    expect(res.json()).toEqual({
      status: "ok",
      checks: { database: "ok", migrations: "ok", redis: "ok" },
    });
  });
});

describe("BullMQ worker", () => {
  const prefix = `test-${randomUUID()}`;
  let worker: WorkerApp;

  beforeAll(async () => {
    worker = await startWorkerApp(
      { db: connection.db, logger },
      { connection: bullmqConnection(TEST_REDIS_URL), prefix },
    );
  });

  afterAll(async () => {
    const queue = worker.queues.get(QUEUES.maintenance);

    await queue?.obliterate({ force: true });
    await worker.close();
  });

  it("registers the recurring jobs", async () => {
    const schedulers = (
      await Promise.all([...worker.queues.values()].map((queue) => queue.getJobSchedulers()))
    ).flat();

    expect(schedulers.map((s) => s.key).toSorted()).toEqual(
      RECURRING_JOBS.map((job) => job.schedulerId).toSorted(),
    );
  });

  it("processes a refresh-token cleanup job end to end", async () => {
    const queue = worker.queues.get(QUEUES.maintenance);
    const [bullWorker] = worker.workers;

    if (!queue || !bullWorker) throw new Error("Worker app did not start");

    const completed = new Promise<Job>((resolve) => {
      bullWorker.on("completed", (job) => {
        if (job.name === REFRESH_TOKEN_CLEANUP_JOB && job.id === "manual-cleanup") resolve(job);
      });
    });

    await queue.add(REFRESH_TOKEN_CLEANUP_JOB, {}, { jobId: "manual-cleanup" });

    const job = await completed;

    expect(job.returnvalue).toEqual({ deleted: 0 });
  });

  it("fails jobs with invalid data permanently, without retrying", async () => {
    const queue = worker.queues.get(QUEUES.maintenance);
    const [bullWorker] = worker.workers;

    if (!queue || !bullWorker) throw new Error("Worker app did not start");

    const failed = new Promise<Job | undefined>((resolve) => {
      bullWorker.on("failed", (job) => {
        if (job?.id === "bad-data") resolve(job);
      });
    });

    await queue.add(REFRESH_TOKEN_CLEANUP_JOB, { unexpected: true }, { jobId: "bad-data" });

    const job = await failed;

    expect(job?.attemptsMade).toBe(1);
    expect(job?.failedReason).toMatch(/Invalid job data/);
  });
});
