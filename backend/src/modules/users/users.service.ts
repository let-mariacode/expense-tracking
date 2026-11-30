import type { Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { unauthorized } from "../../shared/errors/app-error.js";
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

    async updateProfile(userId: string, changes: { baseCurrency?: string }): Promise<UserRow> {
      const user =
        changes.baseCurrency === undefined
          ? await repo.findById(userId)
          : await repo.update(userId, { baseCurrency: changes.baseCurrency });

      if (!user) throw unauthorized();

      return user;
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
