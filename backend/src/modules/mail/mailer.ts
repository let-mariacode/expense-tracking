import { z } from "zod";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** `permanent`: sending the same letter again cannot succeed. */
export class MailError extends Error {
  constructor(
    readonly permanent: boolean,
    message: string,
  ) {
    super(message);

    this.name = "MailError";
  }
}

export const RESEND_URL = "https://api.resend.com/emails";

const errorSchema = z.object({ name: z.string() });

export function createResendMailer(options: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): Mailer {
  const doFetch = options.fetch ?? fetch;

  return {
    async send(mail) {
      let response: Response;

      try {
        response = await doFetch(RESEND_URL, {
          method: "POST",
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            "content-type": "application/json",
            "user-agent": "expense-tracking",
          },
          body: JSON.stringify({
            from: options.from,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
          }),
          signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        });
      } catch (err) {
        throw new MailError(false, `Resend request failed: ${(err as Error).message}`);
      }

      if (response.ok) return;

      // Only the name of the error is kept: the message may quote the recipient's address.
      const body = errorSchema.safeParse(await response.json().catch(() => null));
      const reason = body.success ? body.data.name : "unknown";

      const retry = response.status >= 500 || response.status === 429 || response.status === 409;

      throw new MailError(!retry, `Resend answered ${response.status} (${reason})`);
    },
  };
}

/** Sends nothing and keeps the letters, for tests and for running without an account. */
export function createFakeMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];

  return {
    sent,

    async send(mail) {
      sent.push(mail);
    },
  };
}
