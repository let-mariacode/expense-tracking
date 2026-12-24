import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, unauthorized } from "../../shared/errors/app-error.js";
import { createEmailVerificationRepository } from "../auth/email-verification.repository.js";
import type { MailLanguage } from "../auth/password-reset.mail.js";
import { createPasswordResetRepository } from "../auth/password-reset.repository.js";
import { verifyPassword } from "../auth/password.js";
import { createRefreshTokensRepository } from "../auth/refresh-tokens.repository.js";

import { buildAccountExport } from "./account-export.js";
import { createUsersRepository } from "./users.repository.js";

const invalidPassword = () =>
  new AppError(403, "invalid_password", "The current password is not correct");

const emailTaken = () =>
  new AppError(409, "email_taken", "An account with this email already exists");

export function createUsersService(deps: {
  db: Database;
  now?: () => Date;
  beforeDelete?: (userId: string) => Promise<void>;
  /** Given when mail can be sent: a new address then has to be confirmed first. */
  requestVerification?:
    | ((userId: string, email: string, language: MailLanguage) => Promise<void>)
    | undefined;
}) {
  const repo = createUsersRepository(deps.db);

  const now = deps.now ?? (() => new Date());

  async function requirePassword(userId: string, password: string): Promise<UserRow> {
    const user = await repo.findById(userId);

    if (!user) throw unauthorized();

    if (!(await verifyPassword(user.passwordHash, password))) throw invalidPassword();

    return user;
  }

  return {
    async getProfile(userId: string): Promise<UserRow> {
      const user = await repo.findById(userId);

      if (!user || user.deletedAt) throw unauthorized();

      return user;
    },

    async updateProfile(
      userId: string,
      changes: {
        baseCurrency?: string;
        timezone?: string;
        aiSuggestions?: boolean;
        name?: string | null;
      },
    ): Promise<UserRow> {
      if (changes.timezone !== undefined && !(await repo.timeZoneExists(changes.timezone))) {
        throw invalidField("timezone", "Must be an IANA time zone such as Europe/Kyiv");
      }

      const values = {
        ...(changes.baseCurrency === undefined ? {} : { baseCurrency: changes.baseCurrency }),
        ...(changes.timezone === undefined ? {} : { timezone: changes.timezone }),
        ...(changes.aiSuggestions === undefined
          ? {}
          : { aiSuggestions: changes.aiSuggestions, aiConsentAt: now() }),
        ...(changes.name === undefined ? {} : { name: changes.name }),
      };

      const user =
        Object.keys(values).length === 0
          ? await repo.findById(userId)
          : await repo.update(userId, values);

      if (!user) throw unauthorized();

      return user;
    },

    /** Queues the letter for the address that waits for confirmation, if there is one. */
    async resendVerification(userId: string, language: MailLanguage): Promise<void> {
      if (!deps.requestVerification) {
        throw new AppError(503, "mail_unavailable", "This server cannot send mail");
      }

      const user = await repo.findById(userId);

      if (!user) throw unauthorized();

      const email = user.pendingEmail ?? (user.emailVerifiedAt ? null : user.email);

      if (email) await deps.requestVerification(userId, email, language);
    },

    async changeEmail(
      userId: string,
      input: { email: string; currentPassword: string; language: MailLanguage },
    ): Promise<UserRow> {
      const user = await requirePassword(userId, input.currentPassword);

      // Asking for the address already in use takes back a change that waits for confirmation.
      if (user.email === input.email) {
        if (!user.pendingEmail) return user;

        await createEmailVerificationRepository(deps.db).deleteAllForUser(userId);

        return (await repo.update(userId, { pendingEmail: null })) ?? user;
      }

      if (deps.requestVerification) {
        if (await repo.findByEmail(input.email)) throw emailTaken();

        const waiting = await repo.update(userId, { pendingEmail: input.email });

        if (!waiting) throw unauthorized();

        await deps.requestVerification(userId, input.email, input.language);

        return waiting;
      }

      try {
        const updated = await repo.update(userId, {
          email: input.email,
          emailVerifiedAt: null,
          pendingEmail: null,
        });

        // A reset letter sent to the old address must not open the account any more.
        await createPasswordResetRepository(deps.db).deleteAllForUser(userId);

        if (!updated) throw unauthorized();

        return updated;
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) throw emailTaken();

        throw err;
      }
    },

    async exportData(userId: string) {
      const data = await buildAccountExport(deps.db, userId, now());

      if (!data) throw unauthorized();

      return data;
    },

    async deleteAccount(userId: string, input: { currentPassword: string }): Promise<void> {
      await requirePassword(userId, input.currentPassword);

      await deps.beforeDelete?.(userId);

      await deps.db.transaction(async (tx) => {
        const users = createUsersRepository(tx);

        await users.update(userId, { deletedAt: now() });
        await users.bumpSessionVersion(userId);
        await users.deleteBankConnections(userId);
        await createRefreshTokensRepository(tx).revokeAllForUser(userId);
      });
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
