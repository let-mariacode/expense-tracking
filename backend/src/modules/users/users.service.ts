import type { Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { invalidField, unauthorized } from "../../shared/errors/app-error.js";
import { createUsersRepository } from "./users.repository.js";

export function createUsersService(deps: { db: Database }) {
  const repo = createUsersRepository(deps.db);

  return {
    async getProfile(userId: string): Promise<UserRow> {
      const user = await repo.findById(userId);

      // A valid token for a deleted user is treated as unauthenticated.
      if (!user) throw unauthorized();

      return user;
    },

    async updateProfile(
      userId: string,
      changes: { baseCurrency?: string; timezone?: string },
    ): Promise<UserRow> {
      // The runtime and the database keep separate time zone lists: both must know the zone.
      if (changes.timezone !== undefined && !(await repo.timeZoneExists(changes.timezone))) {
        throw invalidField("timezone", "Must be an IANA time zone such as Europe/Kyiv");
      }

      const values = {
        ...(changes.baseCurrency === undefined ? {} : { baseCurrency: changes.baseCurrency }),
        ...(changes.timezone === undefined ? {} : { timezone: changes.timezone }),
      };

      const user =
        Object.keys(values).length === 0
          ? await repo.findById(userId)
          : await repo.update(userId, values);

      if (!user) throw unauthorized();

      return user;
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
