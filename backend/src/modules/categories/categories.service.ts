import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { CategoryRow } from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { createTransactionsRepository } from "../transactions/transactions.repository.js";
import { createCategoriesRepository } from "./categories.repository.js";

export const categoryNotFound = () => notFound("category_not_found", "Category not found");

async function rejectDuplicate<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (isUniqueViolation(err, "categories_user_kind_name_unique")) {
      throw new AppError(409, "category_exists", "A category with this name already exists");
    }

    throw err;
  }
}

/** Throws unless the category exists for this user and the user may change it. */
async function assertEditable(
  db: Database,
  userId: string,
  id: string,
  lock?: "update",
): Promise<void> {
  const category = await createCategoriesRepository(db).findVisible(userId, id, lock);

  if (!category) throw categoryNotFound();

  if (category.userId === null) {
    throw new AppError(403, "system_category", "System categories cannot be changed");
  }
}

export function createCategoriesService(deps: { db: Database }) {
  const repo = createCategoriesRepository(deps.db);

  return {
    list(userId: string): Promise<CategoryRow[]> {
      return repo.listVisible(userId);
    },

    create(userId: string, input: { name: string; kind: CategoryRow["kind"] }) {
      return rejectDuplicate(
        repo.insert({ ...input, userId, normalizedName: normalizeText(input.name) }),
      );
    },

    async rename(userId: string, id: string, name: string): Promise<CategoryRow> {
      await assertEditable(deps.db, userId, id);

      const updated = await rejectDuplicate(
        repo.rename(userId, id, { name, normalizedName: normalizeText(name) }),
      );

      if (!updated) throw categoryNotFound();

      return updated;
    },

    /** Transactions in the category become uncategorized; each change is audited. */
    async delete(userId: string, id: string): Promise<void> {
      await deps.db.transaction(async (tx) => {
        await assertEditable(tx, userId, id, "update");

        await createTransactionsRepository(tx).clearCategory(userId, id);
        await createCategoriesRepository(tx).delete(userId, id);
      });
    },
  };
}

export type CategoriesService = ReturnType<typeof createCategoriesService>;
