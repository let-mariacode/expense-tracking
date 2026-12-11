import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, unauthorized } from "../../shared/errors/app-error.js";
import { createRefreshTokensRepository } from "../auth/refresh-tokens.repository.js";
import { verifyPassword } from "../auth/password.js";
import { buildAccountExport } from "./account-export.js";
import { createUsersRepository } from "./users.repository.js";

const invalidPassword = () =>
  new AppError(403, "invalid_password", "The current password is not correct");

export function createUsersService(deps: { db: Database; now?: () => Date }) {
  const repo = createUsersRepository(deps.db);
  const now = deps.now ?? (() => new Date());

  /** Re-checks the password for actions that are hard to undo or change how the user logs in. */
  async function requirePassword(userId: string, password: string): Promise<UserRow> {
    const user = await repo.findById(userId);

    if (!user) throw unauthorized();

    if (!(await verifyPassword(user.passwordHash, password))) throw invalidPassword();

    return user;
  }

  return {
    async getProfile(userId: string): Promise<UserRow> {
      const user = await repo.findById(userId);

      // A valid token for a deleted user is treated as unauthenticated.
      // An account waiting for deletion no longer works, whatever access token is left.
      if (!user || user.deletedAt) throw unauthorized();

      return user;
    },

    async updateProfile(
      userId: string,
      changes: { baseCurrency?: string; timezone?: string; name?: string | null },
    ): Promise<UserRow> {
      // The runtime and the database keep separate time zone lists: both must know the zone.
      if (changes.timezone !== undefined && !(await repo.timeZoneExists(changes.timezone))) {
        throw invalidField("timezone", "Must be an IANA time zone such as Europe/Kyiv");
      }

      const values = {
        ...(changes.baseCurrency === undefined ? {} : { baseCurrency: changes.baseCurrency }),
        ...(changes.timezone === undefined ? {} : { timezone: changes.timezone }),
        ...(changes.name === undefined ? {} : { name: changes.name }),
      };

      const user =
        Object.keys(values).length === 0
          ? await repo.findById(userId)
          : await repo.update(userId, values);

      if (!user) throw unauthorized();

      return user;
    },

    /**
     * Changes the login e-mail. There is no verification mail yet (no mail
     * provider, Q24), so the current password is the only proof of ownership;
     * sessions stay signed in. `email` must already be normalised.
     */
    async changeEmail(
      userId: string,
      input: { email: string; currentPassword: string },
    ): Promise<UserRow> {
      const user = await requirePassword(userId, input.currentPassword);

      if (user.email === input.email) return user;

      try {
        const updated = await repo.update(userId, { email: input.email });

        if (!updated) throw unauthorized();

        return updated;
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) {
          throw new AppError(409, "email_taken", "An account with this email already exists");
        }

        throw err;
      }
    },

    /** The user's data as one document, or a 401 for a deleted user. */
    async exportData(userId: string) {
      const data = await buildAccountExport(deps.db, userId, now());

      if (!data) throw unauthorized();

      return data;
    },

    /**
     * Schedules the account for deletion: every session ends at once and the
     * account stops working. After ACCOUNT_DELETION_GRACE_DAYS the daily purge
     * job deletes it and everything it owns. Logging in again before that
     * cancels the deletion. Needs the password.
     */
    async deleteAccount(userId: string, input: { currentPassword: string }): Promise<void> {
      await requirePassword(userId, input.currentPassword);

      await deps.db.transaction(async (tx) => {
        await createUsersRepository(tx).update(userId, { deletedAt: now() });
        await createRefreshTokensRepository(tx).revokeAllForUser(userId);
      });
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
