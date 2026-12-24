import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import {
  defineJob,
  PermanentJobError,
  type RegisteredJob,
} from "../../infrastructure/jobs/jobs.js";
import { emailSchema } from "../../shared/validation/email.js";
import type { MailSetup } from "../mail/config.js";
import { MailError } from "../mail/mailer.js";
import { createUsersRepository } from "../users/users.repository.js";

import {
  MAIL_LANGUAGES,
  passwordResetMail,
  RESET_TOKEN_TTL_MINUTES,
} from "./password-reset.mail.js";
import { createPasswordResetRepository } from "./password-reset.repository.js";
import { generateRefreshToken, hashRefreshToken } from "./refresh-token.js";

export const PASSWORD_RESET_MAIL_JOB = "mail.password-reset";

const dataSchema = z.object({ email: emailSchema, language: z.enum(MAIL_LANGUAGES) }).strict();

export type PasswordResetRequest = z.infer<typeof dataSchema>;

/**
 * The job holds the address only, known to us or not, so that the request for a letter costs the
 * same for both, and no token waits in Redis. The token is made here, just before it is sent.
 */
export function passwordResetMailJob(deps: {
  db: Database;
  mail: MailSetup;
  now?: (() => Date) | undefined;
}): RegisteredJob {
  return defineJob({
    name: PASSWORD_RESET_MAIL_JOB,
    schema: dataSchema,

    async handle({ email, language }) {
      const user = await createUsersRepository(deps.db).findByEmail(email);

      if (!user) return { sent: false };

      const at = deps.now?.() ?? new Date();

      const repo = createPasswordResetRepository(deps.db);

      // As random as a session token, and stored the same way: as a hash.
      const token = generateRefreshToken();

      await repo.deleteExpired(at);

      await repo.insert({
        userId: user.id,
        tokenHash: hashRefreshToken(token),
        expiresAt: new Date(at.getTime() + RESET_TOKEN_TTL_MINUTES * 60 * 1000),
      });

      const { appBaseUrl, mailer } = deps.mail;

      try {
        await mailer.send(passwordResetMail({ to: user.email, language, appBaseUrl, token }));
      } catch (err) {
        if (err instanceof MailError && err.permanent) throw new PermanentJobError(err.message);

        throw err;
      }

      return { sent: true };
    },
  });
}
