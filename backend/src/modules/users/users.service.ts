import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, unauthorized } from "../../shared/errors/app-error.js";
import type { MailLanguage } from "../auth/auth-mail.js";
import { invalidCode, takeCode } from "../auth/email-codes.js";
import { createEmailCodesRepository } from "../auth/email-codes.repository.js";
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
  /** The secret the codes of the letters are hashed with. */
  codeKey: string;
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

        return this.cancelEmailChange(userId);
      }

      // Whether the address is taken is not said here: its owner gets a letter instead of a code.
      if (deps.requestVerification) {
        await createEmailCodesRepository(deps.db).delete("verify", userId);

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

        // A reset code sent to the old address must not open the account any more.
        await createEmailCodesRepository(deps.db).deleteAllForUser(userId);

        if (!updated) throw unauthorized();

        return updated;
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) throw emailTaken();

        throw err;
      }
    },

    /** Drops a change of address that waits for its code. */
    async cancelEmailChange(userId: string): Promise<UserRow> {
      await createEmailCodesRepository(deps.db).delete("verify", userId);

      const user = await repo.update(userId, { pendingEmail: null });

      if (!user) throw unauthorized();

      return user;
    },

    /**
     * Confirms the address the code was sent to: the current one, or the one the account is
     * changing to. `previousEmail` is set when this changed it.
     */
    async confirmEmail(
      userId: string,
      code: string,
    ): Promise<{ user: UserRow; previousEmail: string | null }> {
      let outcome: { user: UserRow; previousEmail: string | null } | undefined;

      try {
        outcome = await deps.db.transaction(async (tx) => {
          const taken = await takeCode(tx, {
            key: deps.codeKey,
            purpose: "verify",
            subject: userId,
            code,
            at: now(),
          });

          const users = createUsersRepository(tx);

          const user = taken && (await users.findById(userId));

          if (!taken || !user) return undefined;

          if (taken.email === user.email) {
            const verified = await users.update(userId, {
              emailVerifiedAt: user.emailVerifiedAt ?? now(),
            });

            return { user: verified ?? user, previousEmail: null };
          }

          if (taken.email !== user.pendingEmail) return undefined;

          const changed = await users.update(userId, {
            email: taken.email,
            pendingEmail: null,
            emailVerifiedAt: now(),
          });

          // A reset code sent to the old address must not open the account any more.
          await createEmailCodesRepository(tx).deleteAllForUser(userId);

          return { user: changed ?? user, previousEmail: user.email };
        });
      } catch (err) {
        // Someone registered the address after the code was sent to it.
        if (isUniqueViolation(err, "users_email_unique")) throw emailTaken();

        throw err;
      }

      if (!outcome) throw invalidCode();

      return outcome;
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
