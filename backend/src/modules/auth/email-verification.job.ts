import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import { emailSchema } from "../../shared/validation/email.js";
import type { MailSetup } from "../mail/config.js";
import { sendMail } from "../mail/send.js";
import { createUsersRepository } from "../users/users.repository.js";

import {
  emailChangedMail,
  VERIFICATION_TOKEN_TTL_HOURS,
  verificationMail,
} from "./email-verification.mail.js";
import { createEmailVerificationRepository } from "./email-verification.repository.js";
import { MAIL_LANGUAGES } from "./password-reset.mail.js";
import { generateRefreshToken, hashRefreshToken } from "./refresh-token.js";

export const VERIFICATION_MAIL_JOB = "mail.email-verification";

export const EMAIL_CHANGED_MAIL_JOB = "mail.email-changed";

/** The token is made here, so that none waits in Redis. */
export function verificationMailJob(deps: {
  db: Database;
  mail: MailSetup;
  now?: (() => Date) | undefined;
}): RegisteredJob {
  return defineJob({
    name: VERIFICATION_MAIL_JOB,
    schema: z
      .object({ userId: z.uuid(), email: emailSchema, language: z.enum(MAIL_LANGUAGES) })
      .strict(),

    async handle({ userId, email, language }) {
      const user = await createUsersRepository(deps.db).findById(userId);

      // The user may have confirmed it, or asked for another address, since the job was queued.
      const wanted =
        user &&
        !user.deletedAt &&
        (user.pendingEmail === email || (user.email === email && !user.emailVerifiedAt));

      if (!wanted) return { sent: false };

      const at = deps.now?.() ?? new Date();

      const repo = createEmailVerificationRepository(deps.db);

      const token = generateRefreshToken();

      await repo.deleteExpired(at);

      await repo.insert({
        userId,
        email,
        tokenHash: hashRefreshToken(token),
        expiresAt: new Date(at.getTime() + VERIFICATION_TOKEN_TTL_HOURS * 60 * 60 * 1000),
      });

      const { appBaseUrl, mailer } = deps.mail;

      await sendMail(mailer, verificationMail({ to: email, language, appBaseUrl, token }));

      return { sent: true };
    },
  });
}

/** Tells the old address that the account no longer uses it. */
export function emailChangedMailJob(deps: { mail: MailSetup }): RegisteredJob {
  return defineJob({
    name: EMAIL_CHANGED_MAIL_JOB,
    schema: z
      .object({ to: emailSchema, newEmail: emailSchema, language: z.enum(MAIL_LANGUAGES) })
      .strict(),

    async handle(data) {
      await sendMail(deps.mail.mailer, emailChangedMail(data));

      return { sent: true };
    },
  });
}
