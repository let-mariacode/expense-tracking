import type { FastifyInstance } from "fastify";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { emailCodes } from "../../infrastructure/database/schema/index.js";
import {
  createTestApp,
  createTestDatabase,
  testAuthConfig,
  truncateAll,
} from "../../test/test-app.js";
import { createFakeMailer } from "../mail/mailer.js";

import { CODE_MAIL_JOB, codeMailJob, emailChangedMailJob } from "./auth-mail.jobs.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;

const mailer = createFakeMailer();

const mail = { mailer };

const PASSWORD = "correct horse battery";

// The queue of the tests runs its job at once.
const enqueueMail = async (name: string, data: object) => {
  const job =
    name === CODE_MAIL_JOB
      ? codeMailJob({ db, mail, codeKey: testAuthConfig.jwtAccessSecret })
      : emailChangedMailJob({ mail });

  await job.run(data, { logger: pino({ level: "silent" }), jobId: "1", attempt: 1 });
};

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());

  app = await createTestApp(db, {}, { enqueueMail });
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(() => {
  mailer.sent.length = 0;
});

afterEach(async () => {
  await db.delete(emailCodes);
  await truncateAll(db);
});

const post = (url: string, payload: object, token?: string, target = app) =>
  target.inject({
    method: "POST",
    url: `/api/v1${url}`,
    payload,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
  });

const lastLetter = () => mailer.sent.at(-1);

const lastCode = () => /\b(\d{6})\b/.exec(lastLetter()?.text ?? "")?.[1] ?? "";

const otherThan = (code: string) => (code === "000000" ? "111111" : "000000");

const signUp = (email: string, extra: object = {}) =>
  post("/auth/register", { email, password: PASSWORD, language: "en", ...extra });

/** Creates an account the whole way and returns its access token. */
async function registered(email: string): Promise<string> {
  await signUp(email);

  const response = await signUp(email, { code: lastCode() });

  expect(response.statusCode).toBe(201);

  return response.json<{ tokens: { access_token: string } }>().tokens.access_token;
}

const login = (email: string, password = PASSWORD) => post("/auth/login", { email, password });

const me = async (token: string) =>
  (
    await app.inject({
      method: "GET",
      url: "/api/v1/users/me",
      headers: { authorization: `Bearer ${token}` },
    })
  ).json<Record<string, unknown>>();

describe("registration with a code", () => {
  it("creates the account only once the code is given", async () => {
    const first = await signUp("Alice@Example.com");

    expect([first.statusCode, first.json()]).toEqual([202, { status: "code_sent" }]);
    expect((await login("alice@example.com")).statusCode).toBe(401);
    expect(lastLetter()?.to).toBe("alice@example.com");

    const second = await signUp("alice@example.com", { code: lastCode() });

    expect(second.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ user: { email_verified: true } });
  });

  it("answers a taken address the same and writes to its owner instead", async () => {
    await registered("alice@example.com");

    const taken = await signUp("alice@example.com");
    const free = await signUp("bob@example.com");

    expect([taken.statusCode, taken.body]).toEqual([free.statusCode, free.body]);
    expect(mailer.sent.at(-2)).toMatchObject({
      to: "alice@example.com",
      subject: "You already have an account",
    });

    const guess = await signUp("alice@example.com", { code: "123456" });

    expect(guess.json()).toMatchObject({ error: { code: "invalid_code" } });
  });

  it("keeps a keyed hash of the code only", async () => {
    await signUp("alice@example.com");

    const [row] = await db.select().from(emailCodes);

    expect(row?.codeHash).toHaveLength(64);
    expect(row?.codeHash).not.toContain(lastCode());
  });

  it("stops accepting a code after five wrong guesses", async () => {
    await signUp("alice@example.com");

    const code = lastCode();

    for (let guess = 0; guess < 5; guess += 1) {
      expect((await signUp("alice@example.com", { code: otherThan(code) })).statusCode).toBe(400);
    }

    expect((await signUp("alice@example.com", { code })).statusCode).toBe(400);
  });

  it("refuses an expired code, and the one a newer letter replaced", async () => {
    await signUp("alice@example.com");

    const first = lastCode();

    // Two codes are the same once in a million: ask until the newer one differs.
    do await signUp("alice@example.com");
    while (lastCode() === first);

    expect((await signUp("alice@example.com", { code: first })).statusCode).toBe(400);

    await db.update(emailCodes).set({ expiresAt: new Date(Date.now() - 1000) });

    expect((await signUp("alice@example.com", { code: lastCode() })).statusCode).toBe(400);
  });

  it("limits how often a code is sent to one address", async () => {
    const limited = await createTestApp(
      db,
      { rateLimit: { max: 100, windowSeconds: 60 } },
      { enqueueMail },
    );

    const ask = () =>
      post("/auth/register", { email: "eve@example.com", password: PASSWORD }, undefined, limited);

    expect([(await ask()).statusCode, (await ask()).statusCode]).toEqual([202, 429]);

    await limited.close();
  });

  it("registers at once when the server cannot send mail", async () => {
    const silent = await createTestApp(db);

    const response = await post(
      "/auth/register",
      { email: "alice@example.com", password: PASSWORD },
      undefined,
      silent,
    );

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ user: { email_verified: false } });

    await silent.close();
  });
});

describe("password reset with a code", () => {
  const ask = (email: string) => post("/auth/password-reset", { email, language: "en" });

  const confirm = (code: string, email = "alice@example.com") =>
    post("/auth/password-reset/confirm", { email, code, new_password: "a quite new passphrase" });

  it("answers any address with an empty 202 and writes to the registered one only", async () => {
    await registered("alice@example.com");
    mailer.sent.length = 0;

    const known = await ask("alice@example.com");
    const unknown = await ask("nobody@example.com");

    expect([known.statusCode, known.body]).toEqual([202, ""]);
    expect([unknown.statusCode, unknown.body]).toEqual([202, ""]);
    expect(mailer.sent.map((letter) => letter.to)).toEqual(["alice@example.com"]);
  });

  it("sets the password once, ends every session and confirms the address", async () => {
    const silent = await createTestApp(db);

    const created = await post(
      "/auth/register",
      { email: "alice@example.com", password: PASSWORD },
      undefined,
      silent,
    );

    await silent.close();

    const token = created.json<{ tokens: { access_token: string } }>().tokens.access_token;

    await ask("alice@example.com");

    const code = lastCode();

    expect((await confirm(code)).statusCode).toBe(204);
    expect(await me(token)).toMatchObject({ error: { code: "unauthorized" } });

    const after = await login("alice@example.com", "a quite new passphrase");

    expect(after.json()).toMatchObject({ user: { email_verified: true } });
    expect((await confirm(code)).statusCode).toBe(400);
  });

  it("does not accept the code of one address for another", async () => {
    await registered("alice@example.com");
    await registered("bob@example.com");

    await ask("alice@example.com");

    expect((await confirm(lastCode(), "bob@example.com")).statusCode).toBe(400);
  });
});

describe("change of address with a code", () => {
  const changeTo = (token: string, email: string) =>
    post("/users/me/email", { email, current_password: PASSWORD, language: "en" }, token);

  const confirm = (token: string, code: string) =>
    post("/users/me/email/verification/confirm", { code, language: "en" }, token);

  it("changes the address once the new one is confirmed, and tells the old one", async () => {
    const token = await registered("alice@example.com");

    expect((await changeTo(token, "new@example.com")).json()).toMatchObject({
      email: "alice@example.com",
      pending_email: "new@example.com",
    });
    expect(lastLetter()?.to).toBe("new@example.com");

    const response = await confirm(token, lastCode());

    expect(response.json()).toMatchObject({ email: "new@example.com", pending_email: null });
    expect(lastLetter()).toMatchObject({ to: "alice@example.com" });
    expect(lastLetter()?.text).toContain("new@example.com");
  });

  it("can be cancelled, and the code then changes nothing", async () => {
    const token = await registered("alice@example.com");

    await changeTo(token, "new@example.com");

    const code = lastCode();

    const cancelled = await app.inject({
      method: "DELETE",
      url: "/api/v1/users/me/email/pending",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(cancelled.json()).toMatchObject({ pending_email: null });
    expect((await confirm(token, code)).statusCode).toBe(400);
  });

  it("does not say that an address is taken: its owner gets the letter", async () => {
    await registered("bob@example.com");

    const token = await registered("alice@example.com");

    const response = await changeTo(token, "bob@example.com");

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ pending_email: "bob@example.com" });
    expect(lastLetter()).toMatchObject({
      to: "bob@example.com",
      subject: "You already have an account",
    });
  });
});

describe("login after deleting the account", () => {
  it("says that the deletion was taken back", async () => {
    const token = await registered("alice@example.com");

    await app.inject({
      method: "DELETE",
      url: "/api/v1/users/me",
      headers: { authorization: `Bearer ${token}` },
      payload: { current_password: PASSWORD },
    });

    expect((await login("alice@example.com")).json()).toMatchObject({ account_restored: true });
    expect((await login("alice@example.com")).json()).toMatchObject({ account_restored: false });
  });
});
