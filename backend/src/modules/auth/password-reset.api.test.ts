import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { passwordResetTokens } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";
import { createFakeMailer } from "../mail/mailer.js";

import { PASSWORD_RESET_MAIL_JOB, passwordResetMailJob } from "./password-reset.job.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;

const mailer = createFakeMailer();

// Registration queues a letter of its own; these tests run the reset jobs only.
const enqueueMail = async (job: string, data: object) => {
  if (job !== PASSWORD_RESET_MAIL_JOB) return;

  await passwordResetMailJob({ db, mail: { mailer, appBaseUrl: "https://app.test" } }).run(data, {
    logger: pino({ level: "silent" }),
    jobId: "1",
    attempt: 1,
  });
};

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());

  app = await createTestApp(db, {}, { enqueueMail });
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  alice = await registerClient(app, "alice@example.com");

  mailer.sent.length = 0;
});

afterEach(async () => {
  await truncateAll(db);
});

const post = (url: string, payload: object, target = app) =>
  target.inject({ method: "POST", url: `/api/v1/auth${url}`, payload });

const ask = (email: string) => post("/password-reset", { email, language: "en" });

const tokenOfLastLetter = () => /#token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? "")?.[1] ?? "";

const login = (password: string) => post("/login", { email: "alice@example.com", password });

describe("password reset", () => {
  it("answers a registered and an unknown address the same, and writes to the registered one", async () => {
    const known = await ask("Alice@Example.com");
    const unknown = await ask("nobody@example.com");

    expect([known.statusCode, known.body]).toEqual([202, unknown.body]);
    expect(unknown.statusCode).toBe(202);

    expect(mailer.sent.map((mail) => mail.to)).toEqual(["alice@example.com"]);
    expect(mailer.sent[0]?.text).toContain("https://app.test/reset-password#token=");
  });

  it("keeps a hash of the token only", async () => {
    await ask("alice@example.com");

    const [row] = await db.select().from(passwordResetTokens);

    expect(row?.tokenHash).not.toBe(tokenOfLastLetter());
    expect(row?.tokenHash).toHaveLength(64);
  });

  it("sets the password once and ends every session", async () => {
    await ask("alice@example.com");

    const token = tokenOfLastLetter();
    const body = { token, new_password: "a quite new passphrase" };

    expect((await post("/password-reset/confirm", body)).statusCode).toBe(204);
    expect((await alice.get("/users/me")).statusCode).toBe(401);
    expect((await login("a quite new passphrase")).statusCode).toBe(200);

    const again = await post("/password-reset/confirm", body);

    expect(again.statusCode).toBe(400);
    expect(again.json()).toMatchObject({ error: { code: "invalid_reset_token" } });
  });

  it("refuses a link older than 30 minutes", async () => {
    await ask("alice@example.com");
    await db.update(passwordResetTokens).set({ expiresAt: new Date(Date.now() - 1000) });

    const response = await post("/password-reset/confirm", {
      token: tokenOfLastLetter(),
      new_password: "a quite new passphrase",
    });

    expect(response.statusCode).toBe(400);
  });

  it("limits letters to one address, registered or not", async () => {
    const limited = await createTestApp(
      db,
      { rateLimit: { max: 100, windowSeconds: 60 } },
      { enqueueMail },
    );

    for (const email of ["alice@example.com", "nobody@example.com"]) {
      const codes: number[] = [];

      for (let n = 0; n < 4; n += 1) {
        codes.push((await post("/password-reset", { email }, limited)).statusCode);
      }

      expect(codes).toEqual([202, 202, 202, 429]);
    }

    await limited.close();
  });

  it("promises no letter when mail is off", async () => {
    const silent = await createTestApp(db);

    const state = await silent.inject({ method: "GET", url: "/api/v1/auth/password-reset" });
    const response = await post("/password-reset", { email: "alice@example.com" }, silent);

    expect(state.json()).toEqual({ available: false });
    expect(response.statusCode).toBe(503);

    await silent.close();
  });
});
