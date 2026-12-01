import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseConnection } from "../../infrastructure/database/client.js";
import { TEST_DATABASE_URL } from "../../test/integration/env.js";
import { truncateAll } from "../../test/test-app.js";
import { createCategoriesService } from "../categories/categories.service.js";
import { createUsersRepository } from "../users/users.repository.js";
import { createWalletsService } from "../wallets/wallets.service.js";
import { createTransactionsService } from "./transactions.service.js";

/** Row locks, NUMERIC sums and timestamp precision on a real connection pool. */
describe("manual transactions (real PostgreSQL)", () => {
  let connection: DatabaseConnection;

  beforeAll(() => {
    connection = createDatabase(TEST_DATABASE_URL);
  });

  afterAll(() => connection.close());

  beforeEach(() => truncateAll(connection.db));

  async function setup() {
    const { db } = connection;

    const user = await createUsersRepository(db).insert({
      email: "tx@example.com",
      passwordHash: "unused",
      baseCurrency: "UAH",
    });

    const wallet = await createWalletsService({ db }).create(user.id, {
      name: "Card",
      type: "bank_card",
      currency: "UAH",
      initialBalance: "0.10",
    });

    return {
      userId: user.id,
      walletId: wallet.id,
      wallets: createWalletsService({ db }),
      categories: createCategoriesService({ db }),
      transactions: createTransactionsService({ db }),
    };
  }

  it("sums balances exactly and pages across identical timestamps", async () => {
    const { userId, walletId, wallets, transactions } = await setup();

    await Promise.all(
      Array.from({ length: 20 }, () =>
        transactions.createManual(userId, { walletId, amount: "0.10", description: "" }),
      ),
    );

    const [wallet] = await wallets.list(userId, false);
    const seen = new Set<string>();
    let cursor: string | undefined;

    do {
      const page = await transactions.list(userId, { limit: 3, cursor });

      for (const row of page.rows) seen.add(row.id);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(wallet?.balance).toBe("2.10");
    expect(seen.size).toBe(20);
  });

  it("leaves no dangling category when a delete races with new transactions", async () => {
    const { userId, walletId, categories, transactions } = await setup();
    const category = await categories.create(userId, { name: "Pets", kind: "expense" });

    const add = () =>
      transactions.createManual(userId, {
        walletId,
        amount: "-1",
        description: "",
        categoryId: category.id,
      });

    const results = await Promise.allSettled([
      add(),
      add(),
      categories.delete(userId, category.id),
      add(),
      add(),
    ]);

    // An add either lands before the delete or is told the category is gone.
    const failures = results.flatMap((r) => (r.status === "rejected" ? [r.reason.code] : []));

    expect(failures.filter((code) => code !== "category_not_found")).toEqual([]);

    const { rows } = await transactions.list(userId, { limit: 100 });

    expect(results[2]?.status).toBe("fulfilled");
    expect(rows.every((row) => row.categoryId === null)).toBe(true);
  });
});
