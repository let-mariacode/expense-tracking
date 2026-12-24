import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { emailVerificationTokens } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";
import { createFakeMailer } from "../mail/mailer.js";

import { emailChangedMailJob, verificationMailJob } from "./email-verification.job.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;

const mailer = createFakeMailer();

const mail = { mailer, appBaseUrl: "https://app.test" };

const enqueueMail = async (name: string, data: object) => {
  const jobs = [verificationMailJob({ db, mail }), emailChangedMailJob({ mail })];

  await jobs
    .find((job) => job.name === name)
    ?.run(data, { logger: pino({ level: "silent" }), jobId: "1", attempt: 1 });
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
  mailer.sent.length = 0;

  alice = await registerClient(app, "alice@example.com");
});

afterEach(async () => {
  await truncateAll(db);
});

const tokenOfLastLetter = () => /#token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? "")?.[1] ?? "";

const confirm = (token: string) =>
  app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token } });

const me = async () => (await alice.get("/users/me")).json<Record<string, unknown>>();

const changeTo = (email: string) =>
  alice.post("/users/me/email", { email, current_password: "correct horse battery" });

describe("email verification", () => {
  it("writes on registration and marks the address confirmed by the link, once", async () => {
    expect(await me()).toMatchObject({ email_verified: false, pending_email: null });
    expect(mailer.sent.map((letter) => letter.to)).toEqual(["alice@example.com"]);

    const token = tokenOfLastLetter();

    expect((await confirm(token)).statusCode).toBe(204);
    expect(await me()).toMatchObject({ email_verified: true });
    expect((await confirm(token)).statusCode).toBe(400);
  });

  it("refuses a link older than a day", async () => {
    await db.update(emailVerificationTokens).set({ expiresAt: new Date(Date.now() - 1000) });

    const response = await confirm(tokenOfLastLetter());

    expect(response.json()).toMatchObject({ error: { code: "invalid_verification_token" } });
  });

  it("sends the letter again while the address is unconfirmed only", async () => {
    expect((await alice.post("/users/me/email/verification", {})).statusCode).toBe(202);
    expect(mailer.sent).toHaveLength(2);

    await confirm(tokenOfLastLetter());
    await alice.post("/users/me/email/verification", {});

    expect(mailer.sent).toHaveLength(2);
  });

  it("changes the address once the new one is confirmed, and tells the old one", async () => {
    const response = await changeTo("new@example.com");

    expect(response.json()).toMatchObject({
      email: "alice@example.com",
      pending_email: "new@example.com",
    });
    expect(mailer.sent.at(-1)?.to).toBe("new@example.com");

    expect((await confirm(tokenOfLastLetter())).statusCode).toBe(204);
    expect(await me()).toMatchObject({
      email: "new@example.com",
      email_verified: true,
      pending_email: null,
    });
    expect(mailer.sent.at(-1)).toMatchObject({ to: "alice@example.com" });
    expect(mailer.sent.at(-1)?.text).toContain("new@example.com");
  });

  it("forgets the change when the current address is asked for again", async () => {
    await changeTo("new@example.com");

    const token = tokenOfLastLetter();

    expect((await changeTo("alice@example.com")).json()).toMatchObject({ pending_email: null });
    expect((await confirm(token)).statusCode).toBe(400);
  });

  it("does not offer an address that another account has", async () => {
    await registerClient(app, "bob@example.com");

    expect((await changeTo("bob@example.com")).statusCode).toBe(409);
  });
});
