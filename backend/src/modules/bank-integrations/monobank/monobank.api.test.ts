import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../../../app/app.js";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankAccounts,
  monobankIntegrations,
  monobankRawItems,
  transactions,
  users,
} from "../../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../../test/api-client.js";
import { createTestDatabase, testAuthConfig, truncateAll } from "../../../test/test-app.js";

import {
  MonobankError,
  STATEMENT_PAGE_SIZE,
  STATEMENT_WINDOW_MS,
  type MonobankClient,
  type StatementItem,
  type StatementRequest,
} from "./client.js";
import type { MonobankSetup } from "./config.js";
import { monobankSyncJob } from "./jobs.js";
import { runSyncStep } from "./sync.js";
import { createTokenCipher, parseTokenKeys } from "./token-cipher.js";
import { checkWebhook, WEBHOOK_CHECK_INTERVAL_MS } from "./webhook.js";

const TOKEN = "good-token";

const BASE_URL = "https://app.example.test";

const silent = { info() {}, warn() {} };

const cipher = createTokenCipher(parseTokenKeys(`1:${randomBytes(32).toString("base64")}`));

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

const movement = (id: string, iso: string, amount: number): StatementItem => ({
  id,
  time: at(iso),
  description: `Movement ${id}`,
  mcc: 5411,
  hold: false,
  amount,
  operationAmount: amount,
  currencyCode: 980,
});

const bank = {
  items: [] as StatementItem[],
  requests: [] as StatementRequest[],
  webhooks: [] as string[],
  held: undefined as string | undefined,
  jars: [] as { id: string; title: string; currencyCode: number; balance: number }[],
  webhookFailure: false,
  failure: undefined as MonobankError | undefined,
};

const client: MonobankClient = {
  async getClientInfo(token) {
    if (token !== TOKEN) throw new MonobankError("invalid_token", "refused");

    return {
      clientId: "c1",
      ...(bank.held ? { webHookUrl: bank.held } : {}),
      jars: bank.jars,
      accounts: [
        {
          id: "acc-uah",
          type: "black",
          currencyCode: 980,
          balance: 1_500_000,
          creditLimit: 500_000,
          maskedPan: ["537541******1234"],
        },
        {
          id: "acc-kwd",
          type: "white",
          currencyCode: 414,
          balance: 1,
          creditLimit: 0,
          maskedPan: [],
        },
      ],
    };
  },

  async getStatement(_token, request) {
    if (bank.failure) throw bank.failure;

    bank.requests.push(request);

    return bank.items
      .filter((i) => i.time >= request.from.getTime() / 1000)
      .filter((i) => i.time <= request.to.getTime() / 1000)
      .toSorted((a, b) => b.time - a.time)
      .slice(0, STATEMENT_PAGE_SIZE);
  },

  async setWebhook(_token, url) {
    if (bank.webhookFailure) throw new MonobankError("unavailable", "refused");

    bank.webhooks.push(url);
    bank.held = url || undefined;
  },
};

const setup: MonobankSetup = { client, cipher, publicBaseUrl: BASE_URL };

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;
let clock: Date;
let wakes: number;

beforeAll(async () => {
  const database = await createTestDatabase();

  db = database.db;
  closeDb = database.close;

  app = await buildApp({
    db,
    auth: testAuthConfig,
    monobank: setup,
    enqueueMonobankSync: async () => {
      wakes += 1;
    },
    enqueueImport: async () => {},
    now: () => clock,
  });

  await app.ready();
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);

  Object.assign(bank, {
    items: [],
    requests: [],
    webhooks: [],
    held: undefined,
    jars: [],
    webhookFailure: false,
    failure: undefined,
  });

  clock = new Date("2026-12-07T12:00:00Z");
  wakes = 0;
  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");
});

const connect = (user: TestClient = alice, history = 0) =>
  user.post("/integrations/monobank", { token: TOKEN, history_months: history });

async function sync(): Promise<number> {
  const [integration] = await db.select().from(monobankIntegrations);

  let steps = 0;

  for (; steps < 100; steps++) {
    const result = await runSyncStep(
      { db, client, cipher, logger: silent, now: () => clock },
      integration!,
    );

    if (result.outcome === "idle") break;

    clock = new Date(clock.getTime() + 60_000);

    if (result.outcome === "failed") break;
  }

  return steps;
}

const wallet = async (user: TestClient = alice) =>
  (await user.get("/wallets")).json<{
    wallets: { id: string; balance: string; source: string; name: string }[];
  }>().wallets[0]!;

const stored = () => db.select().from(transactions);

const webhookPath = () => new URL(bank.webhooks.at(-1)!).pathname;

const push = (item: StatementItem, account = "acc-uah", path = webhookPath()) =>
  app.inject({
    method: "POST",
    url: path,
    payload: { type: "StatementItem", data: { account, statementItem: item } },
  });

describe("connecting", () => {
  it("rejects an invalid token and stores nothing", async () => {
    const res = await alice.post("/integrations/monobank", { token: "wrong" });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_monobank_token");
    expect(await db.select().from(monobankIntegrations)).toHaveLength(0);
    expect((await alice.get("/wallets")).json().wallets).toHaveLength(0);
  });

  it("creates a wallet per supported account and never returns the token", async () => {
    const res = await connect();

    expect(res.statusCode).toBe(201);
    expect(res.body).not.toContain(TOKEN);

    expect(res.json()).toMatchObject({
      connected: true,
      webhook_registered: true,
      accounts: [{ bank_balance: "15000.00", credit_limit: "5000.00" }],
      skipped_accounts: [{ currency_code: 414 }],
    });

    expect(await wallet()).toMatchObject({
      name: "Monobank black *1234",
      source: "monobank",
      balance: "10000.00",
    });

    const [row] = await db.select().from(monobankIntegrations);

    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(wakes).toBe(1);
  });

  it("matches the same wallet again, also after a disconnect", async () => {
    await connect();

    const first = await wallet();

    await connect();
    expect((await alice.delete("/integrations/monobank")).statusCode).toBe(204);
    expect(bank.webhooks.at(-1)).toBe("");
    expect(await db.select().from(monobankIntegrations)).toHaveLength(0);

    await connect();
    expect((await alice.get("/wallets")).json().wallets).toHaveLength(1);
    expect((await wallet()).id).toBe(first.id);
  });

  it("keeps users apart", async () => {
    await connect();

    expect((await bob.get("/integrations/monobank")).json()).toMatchObject({
      connected: false,
      accounts: [],
    });

    expect((await bob.post("/integrations/monobank/sync", {})).statusCode).toBe(404);
    expect((await bob.delete("/integrations/monobank")).statusCode).toBe(404);
  });

  it("refuses a statement file for a synced wallet", async () => {
    await connect();

    const res = await alice.upload(
      "/transactions/import",
      { wallet_id: (await wallet()).id, bank_format: "revolut" },
      { name: "a.csv", type: "text/csv", content: Buffer.from("a,b\n1,2\n") },
    );

    expect(res.json().error.code).toBe("wallet_synced");
  });
});

describe("synchronization", () => {
  it("takes only what follows the connection by default", async () => {
    bank.items = [movement("old", "2026-12-01T10:00:00Z", -10_000)];
    await connect();

    clock = new Date("2026-12-08T12:00:00Z");
    bank.items.push(movement("new", "2026-12-08T09:00:00Z", -25_000));
    await sync();

    expect((await stored()).map((t) => t.providerTransactionId)).toEqual(["new"]);
    expect((await stored())[0]).toMatchObject({ source: "monobank", mcc: "5411" });
    expect((await wallet()).balance).toBe("9750.00");
  });

  it("does not add a movement twice", async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
    bank.items = [movement("new", "2026-12-08T09:00:00Z", -25_000)];
    await sync();

    expect((await alice.post("/integrations/monobank/sync", {})).statusCode).toBe(202);
    await sync();

    expect(await stored()).toHaveLength(1);
    expect((await wallet()).balance).toBe("9750.00");
  });

  it("loads history in 31-day windows and keeps the balance equal to the bank's", async () => {
    bank.items = [
      movement("a", "2026-11-20T10:00:00Z", -10_000),
      movement("b", "2026-10-05T10:00:00Z", 40_000),
    ];

    await connect(alice, 3);
    await sync();

    expect(await stored()).toHaveLength(2);
    expect((await wallet()).balance).toBe("10000.00");

    for (const request of bank.requests) {
      expect(request.to.getTime() - request.from.getTime()).toBeLessThanOrEqual(
        STATEMENT_WINDOW_MS,
      );
    }
  });

  it("keeps walking back through empty windows until the requested depth", async () => {
    bank.items = [movement("old", "2026-07-10T10:00:00Z", 40_000)];
    await connect(alice, 6);
    await sync();

    expect(await stored()).toHaveLength(1);
    expect((await db.select().from(monobankAccounts))[0]?.backfillTarget).toBeNull();
  });

  it("can ask for older history later", async () => {
    bank.items = [movement("a", "2026-11-20T10:00:00Z", -10_000)];
    await connect();
    await sync();
    expect(await stored()).toHaveLength(0);

    await alice.post("/integrations/monobank/sync", { history_months: 2 });
    await sync();

    expect(await stored()).toHaveLength(1);
  });

  it("reads a period again when asked for it, and goes further back for an older one", async () => {
    bank.items = [movement("old", "2026-10-05T10:00:00Z", -10_000)];
    await connect();
    clock = new Date("2026-12-20T12:00:00Z");
    await sync();

    bank.requests = [];
    bank.items.push(movement("late", "2026-12-08T09:00:00Z", -25_000));

    const asked = await alice.post("/integrations/monobank/sync", {
      from: "2026-10-01T00:00:00Z",
      to: "2026-12-09T00:00:00Z",
    });

    expect(asked.statusCode).toBe(202);
    await sync();

    expect((await stored()).map((t) => t.providerTransactionId).toSorted()).toEqual([
      "late",
      "old",
    ]);
  });

  it.each([
    { to: "2026-12-01T00:00:00Z" },
    { from: "2026-12-01T00:00:00Z", to: "2026-11-01T00:00:00Z" },
    { from: "2027-01-01T00:00:00Z" },
    { from: "2000-01-01T00:00:00Z" },
    { from: "2026-12-01" },
  ])("refuses the period %o", async (period) => {
    await connect();

    expect((await alice.post("/integrations/monobank/sync", period)).statusCode).toBe(400);
  });

  it("pages through a window with more than 500 movements", async () => {
    const start = at("2026-11-20T00:00:00Z");

    bank.items = Array.from({ length: 1201 }, (_, i) => ({
      ...movement(`m${i}`, "2026-11-20T00:00:00Z", -100),
      time: start + i * 60,
    }));

    await connect(alice, 1);
    await sync();

    expect(await stored()).toHaveLength(1201);
    expect((await wallet()).balance).toBe("10000.00");
  });

  it("makes at most one request per 60 seconds", async () => {
    await connect(alice, 2);

    const [integration] = await db.select().from(monobankIntegrations);

    const step = () =>
      runSyncStep({ db, client, cipher, logger: silent, now: () => clock }, integration!);

    expect((await step()).outcome).toBe("synced");
    clock = new Date(clock.getTime() + 59_000);
    expect((await step()).outcome).toBe("idle");
    clock = new Date(clock.getTime() + 1_000);
    expect((await step()).outcome).toBe("synced");
  });

  it("records a bank failure and resumes later", async () => {
    await connect();
    bank.failure = new MonobankError("unavailable", "down");
    await sync();

    expect((await alice.get("/integrations/monobank")).json().accounts[0].error_code).toBe(
      "unavailable",
    );

    bank.failure = undefined;
    await sync();

    expect((await alice.get("/integrations/monobank")).json().accounts[0]).toMatchObject({
      error_code: null,
      syncing: false,
    });
  });

  it("stops using a revoked token", async () => {
    await connect();
    bank.failure = new MonobankError("invalid_token", "revoked");
    await sync();

    expect((await alice.get("/integrations/monobank")).json().status).toBe("invalid_token");
    expect((await alice.post("/integrations/monobank/sync", {})).statusCode).toBe(409);
  });
});

describe("webhook", () => {
  beforeEach(async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
  });

  it("answers the bank's check only for the secret it registered", async () => {
    expect(bank.webhooks[0]).toMatch(
      new RegExp(`^${BASE_URL}/api/v1/webhooks/monobank/[\\w-]{43}$`),
    );

    expect((await app.inject({ method: "GET", url: webhookPath() })).statusCode).toBe(200);

    expect(
      (await app.inject({ method: "GET", url: "/api/v1/webhooks/monobank/guess" })).statusCode,
    ).toBe(404);
  });

  it("stores a pushed movement once, however often it arrives", async () => {
    const item = { ...movement("w1", "2026-12-08T11:00:00Z", -5_000), balance: 1_495_000 };

    expect((await push(item)).statusCode).toBe(200);
    expect((await push(item)).statusCode).toBe(200);

    expect(await stored()).toHaveLength(1);
    expect((await wallet()).balance).toBe("9950.00");
    expect(await db.select().from(monobankRawItems)).toHaveLength(1);

    expect((await alice.get("/integrations/monobank")).json().accounts[0].bank_balance).toBe(
      "14950.00",
    );

    bank.items = [item];
    await sync();
    expect(await stored()).toHaveLength(1);

    // However often the bank repeats it, the user hears of one new transaction.
    expect((await alice.get("/notifications")).json().notifications).toMatchObject([
      { kind: "sync_done", params: { imported: 1 } },
    ]);
  });

  it("does not bring back a hidden movement", async () => {
    const item = movement("w1", "2026-12-08T11:00:00Z", -5_000);

    await push(item);

    const [row] = await stored();

    await db.update(transactions).set({ deletedAt: clock }).where(eq(transactions.id, row!.id));
    await push(item);

    expect(await stored()).toHaveLength(1);
  });

  it("accepts and ignores an unknown account, rejects a malformed event", async () => {
    const item = movement("w1", "2026-12-08T11:00:00Z", -5_000);

    expect((await push(item, "someone-else")).statusCode).toBe(200);
    expect((await push({ id: "x" } as StatementItem)).statusCode).toBe(400);
    expect(await stored()).toHaveLength(0);
  });

  it("stops working after a disconnect", async () => {
    const path = webhookPath();

    await alice.delete("/integrations/monobank");

    expect(
      (await push(movement("w1", "2026-12-08T11:00:00Z", -5_000), "acc-uah", path)).statusCode,
    ).toBe(404);
  });
});

describe("deleted accounts", () => {
  beforeEach(async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
  });

  it("are disconnected from Monobank at once", async () => {
    const path = webhookPath();

    const deleted = await alice.delete("/users/me", { current_password: "correct horse battery" });

    expect(deleted.statusCode).toBe(204);
    expect(await db.select().from(monobankIntegrations)).toHaveLength(0);
    expect(bank.webhooks.at(-1)).toBe("");
    expect((await app.inject({ method: "GET", url: path })).statusCode).toBe(404);
  });

  it("get nothing from a webhook or a sync while the connection is still stored", async () => {
    await db.update(users).set({ deletedAt: clock }).where(eq(users.id, alice.userId));

    const item = movement("w1", "2026-12-08T11:00:00Z", -5_000);

    expect((await push(item)).statusCode).toBe(404);

    const requests = bank.requests.length;

    const job = monobankSyncJob({ db, client, cipher, now: () => clock });

    await job.run({}, { logger: silent as never } as never);

    expect(bank.requests).toHaveLength(requests);
    expect(await stored()).toHaveLength(0);
  });
});

describe("holds", () => {
  const hold = (id: string, iso: string, amount: number): StatementItem => ({
    ...movement(id, iso, amount),
    hold: true,
  });

  beforeEach(async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
  });

  it("stores a hold as pending and counts it in the balance", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    expect(await stored()).toMatchObject([{ status: "pending" }]);
    expect((await wallet()).balance).toBe("9950.00");

    const [listed] = (await alice.get("/transactions")).json().transactions;

    expect(listed.status).toBe("pending");
  });

  it("posts the same item with its final amount and keeps the user's category", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));
    await db.update(transactions).set({ categoryOverridden: true });

    await push(movement("h1", "2026-12-08T11:00:00Z", -5_400));

    expect(await stored()).toMatchObject([
      { status: "posted", settlementAmount: "-54.00", categoryOverridden: true },
    ]);

    expect((await wallet()).balance).toBe("9946.00");
    expect(await db.select().from(monobankRawItems)).toHaveLength(1);
  });

  it("does not change a posted movement when the bank repeats it with another amount", async () => {
    await push(movement("p1", "2026-12-08T11:00:00Z", -5_000));
    await push(movement("p1", "2026-12-08T11:00:00Z", -9_000));

    expect(await stored()).toMatchObject([{ status: "posted", settlementAmount: "-50.00" }]);
  });

  it("drops a hold the bank replaced with an item of another id", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    clock = new Date("2026-12-08T13:00:00Z");
    bank.items = [movement("final", "2026-12-08T11:05:00Z", -5_400)];
    await sync();

    const live = (await stored()).filter((t) => !t.deletedAt);

    expect(live.map((t) => [t.providerTransactionId, t.status])).toEqual([["final", "posted"]]);

    expect((await wallet()).balance).toBe("9946.00");
  });

  it("keeps a hold the bank still lists, and one outside the synchronized window", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    clock = new Date("2026-12-08T13:00:00Z");
    bank.items = [hold("h1", "2026-12-08T11:00:00Z", -5_000)];
    await sync();

    expect(await stored()).toMatchObject([{ providerTransactionId: "h1", status: "pending" }]);

    bank.items = [];
    clock = new Date("2026-12-20T13:00:00Z");
    await db.update(monobankAccounts).set({ syncedTo: new Date("2026-12-19T00:00:00Z") });
    await sync();

    expect(await stored()).toHaveLength(1);
  });
});

describe("bank details", () => {
  beforeEach(async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
  });

  it("keeps the counterparty, the bank comment, cashback and fee, and shows them in the API", async () => {
    await push({
      ...movement("d1", "2026-12-08T11:00:00Z", -95_000),
      originalMcc: 7997,
      cashbackAmount: 1_900,
      commissionRate: 0,
      comment: "  За каву  ",
      counterName: "ТОВ «ВОРОНА»",
      counterEdrpou: "3096889974",
      counterIban: "UA898999980000355639201001404",
    });

    expect(await stored()).toMatchObject([
      {
        originalMcc: "7997",
        counterpartyName: "ТОВ «ВОРОНА»",
        counterpartyTaxId: "3096889974",
        bankComment: "За каву",
        cashbackAmount: "19.00",
        commissionAmount: null,
        merchantName: "ТОВ «ВОРОНА»",
      },
    ]);

    const [listed] = (await alice.get("/transactions")).json().transactions;

    expect(listed).toMatchObject({
      counterparty_name: "ТОВ «ВОРОНА»",
      bank_comment: "За каву",
      cashback_amount: "19.00",
      commission_amount: null,
      original_mcc: "7997",
    });

    expect(listed.mcc_info).toMatchObject({ group: "ROS", name_uk: "Продукти" });
    expect(JSON.stringify(listed)).not.toContain("UA89899998");
  });

  it("hints that a transfer-coded movement may be a transfer between wallets", async () => {
    await push({ ...movement("t1", "2026-12-08T11:00:00Z", -50_000), mcc: 4829 });
    await push({ ...movement("t2", "2026-12-08T11:01:00Z", -5_000), originalMcc: 6011 });
    await push(movement("t3", "2026-12-08T11:02:00Z", -5_000));

    const hints = (await alice.get("/transactions"))
      .json()
      .transactions.map((t: { description: string; transfer_hint: boolean }) => [
        t.description,
        t.transfer_hint,
      ]);

    expect(hints).toEqual([
      ["Movement t3", false],
      ["Movement t2", true],
      ["Movement t1", true],
    ]);
  });

  it("stores nothing extra for a plain card purchase", async () => {
    await push(movement("d2", "2026-12-08T11:00:00Z", -5_000));

    expect(await stored()).toMatchObject([
      { originalMcc: null, counterpartyName: null, bankComment: null, merchantName: null },
    ]);
  });

  it("refreshes the details when a hold is settled", async () => {
    await push({ ...movement("d3", "2026-12-08T11:00:00Z", -5_000), hold: true });
    await push({ ...movement("d3", "2026-12-08T11:00:00Z", -5_000), comment: "Подарунок" });

    expect(await stored()).toMatchObject([{ status: "posted", bankComment: "Подарунок" }]);
  });
});

describe("webhook check", () => {
  const check = async () => {
    const [integration] = await db.select().from(monobankIntegrations);

    return checkWebhook(
      { db, client, cipher, publicBaseUrl: BASE_URL, logger: silent, now: () => clock },
      integration!,
    );
  };

  const later = (ms = WEBHOOK_CHECK_INTERVAL_MS + 1000) => {
    clock = new Date(clock.getTime() + ms);
  };

  beforeEach(async () => {
    await connect();
  });

  it("leaves a webhook alone when the bank holds ours", async () => {
    expect(await check()).toBe("ok");
    expect(bank.webhooks).toHaveLength(1);

    expect((await alice.get("/integrations/monobank")).json()).toMatchObject({
      webhook_state: "ok",
    });
  });

  it("asks the bank at most every six hours", async () => {
    expect(await check()).toBe("ok");

    later(120_000);
    expect(await check()).toBe("skipped");

    later();
    expect(await check()).toBe("ok");
  });

  it("registers a new webhook when the bank has none, and the old URL stops working", async () => {
    const oldPath = webhookPath();

    bank.held = undefined;

    expect(await check()).toBe("repaired");
    expect(bank.webhooks).toHaveLength(2);
    expect(webhookPath()).not.toBe(oldPath);
    expect((await app.inject({ method: "GET", url: oldPath })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: webhookPath() })).statusCode).toBe(200);

    expect((await alice.get("/integrations/monobank")).json()).toMatchObject({
      webhook_registered: true,
      webhook_state: "repaired",
    });
  });

  it("also replaces a webhook that is not ours", async () => {
    bank.held = "https://elsewhere.example.test/hook";

    expect(await check()).toBe("repaired");
  });

  it("reports a webhook that could not be registered again, and tries again next time", async () => {
    bank.held = undefined;
    bank.webhookFailure = true;

    expect(await check()).toBe("repair_failed");

    expect((await alice.get("/integrations/monobank")).json()).toMatchObject({
      webhook_registered: false,
      webhook_state: "repair_failed",
    });

    bank.webhookFailure = false;
    later();

    expect(await check()).toBe("repaired");
  });

  it("retries soon after the bank could not be reached, keeping the last state", async () => {
    expect(await check()).toBe("ok");
    later();

    const original = client.getClientInfo;

    client.getClientInfo = async () => {
      throw new MonobankError("unavailable", "down");
    };

    expect(await check()).toBe("failed");
    client.getClientInfo = original;
    later(WEBHOOK_CHECK_INTERVAL_MS / 6);

    expect(await check()).toBe("ok");
  });

  it("marks the connection invalid when the bank refuses the token", async () => {
    later();

    const original = client.getClientInfo;

    client.getClientInfo = async () => {
      throw new MonobankError("invalid_token", "refused");
    };

    expect(await check()).toBe("failed");
    client.getClientInfo = original;
    expect((await db.select().from(monobankIntegrations))[0]?.status).toBe("invalid_token");
  });

  it("does nothing without a public URL", async () => {
    const [integration] = await db.select().from(monobankIntegrations);

    expect(
      await checkWebhook({ db, client, cipher, logger: silent, now: () => clock }, integration!),
    ).toBe("skipped");
  });
});

describe("webhook logging", () => {
  it("never writes the secret to the log", async () => {
    const lines: string[] = [];

    const logged = await buildApp(
      { db, auth: testAuthConfig, monobank: setup, now: () => clock },
      { logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } } },
    );

    await connect();

    const path = webhookPath();

    await logged.inject({ method: "GET", url: path });
    await logged.inject({ method: "POST", url: path, payload: { type: "Other", data: {} } });
    await logged.inject({ method: "POST", url: path, payload: {} });
    await logged.close();

    expect(lines.join("")).not.toContain(path.split("/").at(-1));
  });
});

describe("jars", () => {
  const jar = { id: "jar-1", title: "Trip", currencyCode: 980, balance: 250_000 };

  const wallets = async () =>
    (await alice.get("/wallets")).json<{
      wallets: { id: string; name: string; type: string; kind: string; balance: string }[];
    }>().wallets;

  it("makes each jar a wallet marked as a jar, with the jar's balance", async () => {
    bank.jars = [jar];

    const res = await connect();

    expect(res.statusCode).toBe(201);
    expect(res.json().accounts.map((a: { kind: string }) => a.kind)).toEqual(["regular", "jar"]);

    const jarWallet = (await wallets()).find((w) => w.kind === "jar");

    expect(jarWallet).toMatchObject({
      name: "Monobank jar Trip",
      type: "ewallet",
      balance: "2500.00",
    });

    expect((await wallets()).filter((w) => w.kind === "regular")).toHaveLength(1);
  });

  it("matches the same jar again and skips a jar in an unsupported currency", async () => {
    bank.jars = [jar, { id: "jar-2", title: "Odd", currencyCode: 414, balance: 1 }];

    await connect();
    await connect();

    expect((await wallets()).filter((w) => w.kind === "jar")).toHaveLength(1);
    expect(await db.select().from(monobankAccounts)).toHaveLength(2);
  });

  it("reads a jar's statement by its id within the shared one-request-a-minute limit", async () => {
    bank.jars = [jar];
    bank.items = [movement("m1", "2026-12-06T10:00:00Z", 100_000)];

    await connect();
    await sync();

    expect(new Set(bank.requests.map((r) => r.accountId))).toEqual(new Set(["acc-uah", "jar-1"]));

    const times = bank.requests.map((r) => r.to.getTime());

    expect(bank.requests.length).toBeGreaterThanOrEqual(2);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it("hints that any unlinked movement of a jar may be a transfer, but not a card purchase", async () => {
    bank.jars = [jar];

    await connect();

    await push(movement("c1", "2026-12-06T10:00:00Z", -5_000));
    await push(movement("j1", "2026-12-06T10:05:00Z", 100_000), "jar-1");

    const listed = (await alice.get("/transactions")).json<{
      transactions: { description: string; transfer_hint: boolean }[];
    }>().transactions;

    expect(Object.fromEntries(listed.map((t) => [t.description, t.transfer_hint]))).toEqual({
      "Movement c1": false,
      "Movement j1": true,
    });
  });
});

describe("what the user added to a hold", () => {
  const hold = (id: string, iso: string, amount: number): StatementItem => ({
    ...movement(id, iso, amount),
    description: "Cafe",
    hold: true,
  });

  const final = (amount: number): StatementItem => ({
    ...movement("final", "2026-12-08T11:05:00Z", amount),
    description: "Cafe",
  });

  beforeEach(async () => {
    await connect();
    clock = new Date("2026-12-08T12:00:00Z");
  });

  async function replaceWith(items: StatementItem[]) {
    clock = new Date("2026-12-08T13:00:00Z");
    bank.items = items;
    await sync();
  }

  const live = async () => (await alice.get("/transactions")).json().transactions;

  it("moves the chosen category and the parts onto the confirmed movement", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    const [pending] = await live();

    await alice.put(`/transactions/${pending.id}/splits`, {
      splits: [{ amount: "-20.00" }, { amount: "-30.00" }],
    });

    await db.update(transactions).set({ categoryId: null, categoryOverridden: true });

    await replaceWith([final(-6_000)]);

    const [confirmed, ...rest] = await live();

    expect(rest).toEqual([]);
    expect(confirmed).toMatchObject({ settlement_amount: "-60.00", category_id: null });
    expect(confirmed.splits.map((p: { amount: string }) => p.amount)).toEqual(["-24.00", "-36.00"]);

    const rows = await stored();

    expect(rows.find((r) => r.providerTransactionId === "final")?.categoryOverridden).toBe(true);
    expect(rows.find((r) => r.providerTransactionId === "h1")?.deletedAt).not.toBeNull();

    const restore = await alice.post(`/transactions/${pending.id}/restore`, {});

    expect(restore.statusCode).toBe(409);
  });

  it("removes nothing on an empty answer", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    await replaceWith([]);

    expect(await live()).toHaveLength(1);
  });

  it("brings back a removed hold that the bank lists again", async () => {
    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    const other = movement("o1", "2026-12-08T11:30:00Z", -1_000);

    await replaceWith([other]);

    expect(await live()).toHaveLength(1);

    await push(hold("h1", "2026-12-08T11:00:00Z", -5_000));

    expect(await live()).toHaveLength(2);
    expect((await wallet()).balance).toBe("9940.00");
  });
});
