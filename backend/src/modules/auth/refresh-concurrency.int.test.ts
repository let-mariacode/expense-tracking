import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseConnection } from "../../infrastructure/database/client.js";
import { refreshTokens } from "../../infrastructure/database/schema/index.js";
import { TEST_DATABASE_URL } from "../../test/integration/env.js";
import { testAuthConfig, truncateAll } from "../../test/test-app.js";
import { createAuthService, type AuthService } from "./auth.service.js";

/**
 * PGlite has a single connection, so the `SELECT ... FOR UPDATE` path in
 * AuthService.refresh only runs serially there. These tests use a real pool
 * so concurrent refreshes really race for the row lock.
 */
describe("refresh-token rotation under concurrency (real PostgreSQL)", () => {
  let connection: DatabaseConnection;
  let auth: AuthService;

  beforeAll(() => {
    connection = createDatabase(TEST_DATABASE_URL);
    auth = createAuthService({
      db: connection.db,
      config: testAuthConfig,
      signAccessToken: (userId) => `access-${userId}`,
    });
  });

  afterAll(() => connection.close());

  beforeEach(() => truncateAll(connection.db));

  async function familyRows(userId: string) {
    return connection.db.select().from(refreshTokens).where(eq(refreshTokens.userId, userId));
  }

  it("lets exactly one of several concurrent refreshes of the same token succeed", async () => {
    const { user, tokens } = await auth.register({
      email: "race@example.com",
      password: "x".repeat(12),
      baseCurrency: "UAH",
    });

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => auth.refresh(tokens.refreshToken)),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);

    for (const failure of rejected) {
      expect(failure.reason).toMatchObject({ statusCode: 401, code: "invalid_refresh_token" });
    }

    // The losers presented a token that was revoked by then, which counts as
    // reuse: the whole family, including the winner's new token, is revoked.
    // This is the documented trade-off in docs/auth.md.
    const rows = await familyRows(user.id);

    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("rotates normally when refreshes are sequential", async () => {
    const { user, tokens } = await auth.register({
      email: "serial@example.com",
      password: "x".repeat(12),
      baseCurrency: "UAH",
    });

    const first = await auth.refresh(tokens.refreshToken);
    const second = await auth.refresh(first.refreshToken);

    const rows = await familyRows(user.id);
    const active = rows.filter((row) => row.revokedAt === null);

    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(rows).toHaveLength(3);
    expect(active).toHaveLength(1);
  });
});
