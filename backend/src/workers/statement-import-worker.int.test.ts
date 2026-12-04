import { Queue } from "bullmq";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseConnection } from "../infrastructure/database/client.js";
import { imports, transactions } from "../infrastructure/database/schema/index.js";
import { bullmqConnection, DEFAULT_JOB_OPTIONS, QUEUES } from "../infrastructure/jobs/jobs.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService } from "../modules/currencies/rates.service.js";
import { PROCESS_IMPORT_JOB } from "../modules/statement-import/imports.job.js";
import { registerClient } from "../test/api-client.js";
import { TEST_DATABASE_URL, TEST_REDIS_URL } from "../test/integration/env.js";
import { fakeMonobank, fakeNbu, memoryRateStore } from "../test/rates.js";
import { excelSerial, privatRow, privatXlsx } from "../test/statement-fixtures.js";
import { createTestApp, truncateAll } from "../test/test-app.js";
import { startWorkerApp, type WorkerApp } from "./worker-app.js";

const PREFIX = "test-statement-import";

/** The whole path: upload, queue in Redis, the worker process, the stored result. */
describe("statement import through BullMQ (real PostgreSQL and Redis)", () => {
  let connection: DatabaseConnection;
  let app: FastifyInstance;
  let worker: WorkerApp;
  let queue: Queue;

  beforeAll(async () => {
    connection = createDatabase(TEST_DATABASE_URL);

    const settings = { connection: bullmqConnection(TEST_REDIS_URL), prefix: PREFIX };

    queue = new Queue(QUEUES.imports, { ...settings, defaultJobOptions: DEFAULT_JOB_OPTIONS });

    app = await createTestApp(
      connection.db,
      {},
      {
        enqueueImport: async (importId) =>
          void (await queue.add(PROCESS_IMPORT_JOB, { importId }, { jobId: importId })),
      },
    );

    const logger = pino({ level: "silent" });

    worker = await startWorkerApp(
      {
        db: connection.db,
        logger,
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

  beforeEach(() => truncateAll(connection.db));

  it("imports an uploaded statement in the worker", async () => {
    const client = await registerClient(app, "queue@example.com");
    const wallet = (
      await client.post("/wallets", { name: "Card", type: "bank_card", currency: "UAH" })
    ).json<{ id: string }>();

    const res = await client.upload(
      "/transactions/import",
      { wallet_id: wallet.id, bank_format: "privatbank" },
      {
        name: "s.xlsx",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content: privatXlsx([
          privatRow(excelSerial(2026, 11, 3, 10, 0), "Кава", -45),
          privatRow(excelSerial(2026, 11, 3, 11, 0), "Хліб", -30),
        ]),
      },
    );

    expect(res.statusCode).toBe(202);

    const id = res.json<{ id: string }>().id;

    await expect
      .poll(
        async () =>
          (await connection.db.select().from(imports).where(eq(imports.id, id)))[0]?.status,
        { timeout: 15_000, interval: 100 },
      )
      .toBe("completed");

    const [done] = await connection.db.select().from(imports).where(eq(imports.id, id));

    expect(done).toMatchObject({ importedCount: 2, totalRows: 2, fileContent: null });
    expect((await connection.db.select().from(transactions)).length).toBe(2);
  });
});
