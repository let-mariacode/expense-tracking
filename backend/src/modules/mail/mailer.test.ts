import { describe, expect, it, vi } from "vitest";

import { createResendMailer, MailError, RESEND_URL } from "./mailer.js";

const mail = { to: "nick@example.com", subject: "Hello", text: "World" };

const mailer = (fetch: typeof globalThis.fetch) =>
  createResendMailer({ apiKey: "key-for-a-test", from: "onboarding@resend.dev", fetch });

describe("Resend mailer", () => {
  it("posts the letter with the key", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ id: "1" }));

    await mailer(fetch).send(mail);

    const [url, init] = fetch.mock.calls[0] ?? [];

    expect(url).toBe(RESEND_URL);
    expect(init?.headers).toMatchObject({ authorization: "Bearer key-for-a-test" });

    expect(JSON.parse(init?.body as string)).toEqual({
      from: "onboarding@resend.dev",
      to: ["nick@example.com"],
      subject: "Hello",
      text: "World",
    });
  });

  it.each([
    [403, true],
    [422, true],
    [429, false],
    [500, false],
  ])("knows whether to retry after %i", async (status, permanent) => {
    const fetch = async () =>
      Response.json({ name: "validation_error", message: "nick@example.com" }, { status });

    const failure = await mailer(fetch)
      .send(mail)
      .catch((err: unknown) => err as MailError);

    expect(failure).toBeInstanceOf(MailError);
    expect(failure).toMatchObject({ permanent });
    expect((failure as MailError).message).not.toContain("nick@");
  });
});
