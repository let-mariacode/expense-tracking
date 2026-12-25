import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import { emailSchema } from "../../shared/validation/email.js";
import type { MailSetup } from "../mail/config.js";
import { sendMail } from "../mail/send.js";
import { createUsersRepository } from "../users/users.repository.js";

import { alreadyRegisteredMail, codeMail, emailChangedMail, MAIL_LANGUAGES } from "./auth-mail.js";
import { issueCode } from "./email-codes.js";
import { createEmailCodesRepository } from "./email-codes.repository.js";

export const CODE_MAIL_JOB = "mail.code";

export const EMAIL_CHANGED_MAIL_JOB = "mail.email-changed";

const language = z.enum(MAIL_LANGUAGES);

// Not a secret: without the key of the server it says nothing about the code.
const seed = z.uuid().optional();

const codeRequestSchema = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("register"), email: emailSchema, language, seed }).strict(),
  z.object({ purpose: z.literal("reset"), email: emailSchema, language, seed }).strict(),
  z
    .object({ purpose: z.literal("verify"), userId: z.uuid(), email: emailSchema, language, seed })
    .strict(),
]);

export type CodeRequest = z.infer<typeof codeRequestSchema>;

/**
 * The job holds no code, so that none waits in Redis: it is made here, just before it is sent. It
 * also decides here who gets what, so that the request costs the same for every address.
 */
export function codeMailJob(deps: {
  db: Database;
  mail: MailSetup;
  /** The secret the codes are hashed with. */
  codeKey: string;
  now?: (() => Date) | undefined;
}): RegisteredJob {
  return defineJob({
    name: CODE_MAIL_JOB,
    schema: codeRequestSchema,

    async handle(request) {
      const { purpose, email, language: inLanguage } = request;

      const users = createUsersRepository(deps.db);

      const owner = await users.findByEmail(email);

      const send = async (subject: string, userId: string | null) => {
        const code = await issueCode(deps.db, {
          key: deps.codeKey,
          purpose,
          subject,
          email,
          userId,
          at: deps.now?.() ?? new Date(),
          seed: request.seed,
        });

        await sendMail(
          deps.mail.mailer,
          codeMail({ to: email, language: inLanguage, purpose, code }),
        );
      };

      const tellTheOwner = () =>
        sendMail(deps.mail.mailer, alreadyRegisteredMail({ to: email, language: inLanguage }));

      if (request.purpose === "register") {
        if (owner) await tellTheOwner();
        else await send(email, null);

        return { sent: true };
      }

      if (request.purpose === "reset") {
        if (!owner) return { sent: false };

        await send(email, owner.id);

        return { sent: true };
      }

      const user = await users.findById(request.userId);

      // The user may have confirmed it, or asked for another address, since the job was queued.
      const wanted =
        user &&
        !user.deletedAt &&
        (user.pendingEmail === email || (user.email === email && !user.emailVerifiedAt));

      if (!wanted) return { sent: false };

      if (owner && owner.id !== user.id) {
        await createEmailCodesRepository(deps.db).delete("verify", user.id);
        await tellTheOwner();
      } else {
        await send(user.id, user.id);
      }

      return { sent: true };
    },
  });
}

/** Tells the old address that the account no longer uses it. */
export function emailChangedMailJob(deps: { mail: MailSetup }): RegisteredJob {
  return defineJob({
    name: EMAIL_CHANGED_MAIL_JOB,
    schema: z.object({ to: emailSchema, newEmail: emailSchema, language }).strict(),

    async handle(data) {
      await sendMail(deps.mail.mailer, emailChangedMail(data));

      return { sent: true };
    },
  });
}
