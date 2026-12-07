import { randomBytes } from "node:crypto";
import { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app/app.js";
import { createDatabase, type DatabaseConnection } from "../infrastructure/database/client.js";
import { transactions } from "../infrastructure/database/schema/index.js";
import { bullmqConnection, DEFAULT_JOB_OPTIONS, QUEUES } from "../infrastructure/jobs/jobs.js";
import { createMonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import { MONOBANK_SYNC_JOB } from "../modules/bank-integrations/monobank/jobs.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService } from "../modules/currencies/rates.service.js";
import { registerClient } from "../test/api-client.js";
import { TEST_DATABASE_URL, TEST_REDIS_URL } from "../test/integration/env.js";
import { fakeMonobank, fakeNbu, memoryRateStore } from "../test/rates.js";
import { testAuthConfig, truncateAll } from "../test/test-app.js";
import { startWorkerApp, type WorkerApp } from "./worker-app.js";

const PREFIX = "test-monobank-sync";

/** Connect through the API, then the worker loads the fake bank's history. */
describe("Monobank sync through BullMQ (real PostgreSQL and Redis, fake bank)", () => {
  let connection: DatabaseConnection;
  let app: FastifyInstance;
  let worker: WorkerApp;
  let queue: Queue;

  beforeAll(async () => {
    connection = createDatabase(TEST_DATABASE_URL);
    await truncateAll(connection.db);

    const settings = { connection: bullmqConnection(TEST_REDIS_URL), prefix: PREFIX };
    const monobank = createMonobankSetup({
      mode: "fake",
      tokenKeys: `1:${randomBytes(32).toString("base64")}`,
      publicBaseUrl: undefined,
    });

    queue = new Queue(QUEUES.monobank, { ...settings, defaultJobOptions: DEFAULT_JOB_OPTIONS });

    app = await buildApp({
      db: connection.db,
      auth: testAuthConfig,
      monobank,
      enqueueMonobankSync: async () => void (await queue.add(MONOBANK_SYNC_JOB, {})),
    });

    await app.ready();

    const logger = pino({ level: "silent" });

    worker = await startWorkerApp(
      {
        db: connection.db,
        logger,
        monobank,
        ratesService: createRatesService({
          db: connection.db,
          historical: fakeNbu().provider,
          current: fakeMonobank().provider,
          cache: createRateCache(memoryRateStore().store, logger),
          logger,
        }),
      },
      settings,
    );
  });

  afterAll(async () => {
    for (const opened of worker.queues.values()) await opened.obliterate({ force: true });

    await queue.obliterate({ force: true });
    await worker.close();
    await queue.close();
    await app.close();
    await connection.close();
  });

  it("makes the first catch-up in the worker", async () => {
    const client = await registerClient(app, "monobank-queue@example.com");

    const res = await client.post("/integrations/monobank", {
      token: "fake-integration",
      history_months: 1,
    });

    expect(res.statusCode).toBe(201);

    // One request a minute: the first step is the only one this test can wait for.
    await expect
      .poll(
        async () =>
          (await client.get("/integrations/monobank"))
            .json<{ accounts: { last_synced_at: string | null }[] }>()
            .accounts.some((account) => account.last_synced_at !== null),
        { timeout: 40_000, interval: 250 },
      )
      .toBe(true);

    // Nothing but movements the bank has since the connection, which is none yet.
    expect(await connection.db.select().from(transactions)).toHaveLength(0);
  }, 60_000);
});
