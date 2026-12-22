import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { CategoryRow } from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { createTransactionsRepository } from "../transactions/transactions.repository.js";

import { createCategoriesRepository } from "./categories.repository.js";
import { isSystemCategoryName } from "./system-names.js";

export const categoryNotFound = () => notFound("category_not_found", "Category not found");

const categoryExists = () =>
  new AppError(409, "category_exists", "A category with this name already exists");

async function rejectDuplicate<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (isUniqueViolation(err, "categories_user_kind_name_unique")) {
      throw categoryExists();
    }

    throw err;
  }
}

async function assertEditable(
  db: Database,
  userId: string,
  id: string,
  lock?: "update",
): Promise<CategoryRow> {
  const category = await createCategoriesRepository(db).findVisible(userId, id, lock);

  if (!category) throw categoryNotFound();

  if (category.userId === null) {
    throw new AppError(403, "system_category", "System categories cannot be changed");
  }

  return category;
}

export function createCategoriesService(deps: { db: Database }) {
  const repo = createCategoriesRepository(deps.db);

  // The unique index knows only the user's own names: a built-in one has a slug, not a name.
  async function assertNotSystemName(userId: string, kind: CategoryRow["kind"], name: string) {
    const slugs = (await repo.listVisible(userId)).flatMap((category) =>
      category.userId === null && category.kind === kind && category.slug ? [category.slug] : [],
    );

    if (isSystemCategoryName(slugs, name)) throw categoryExists();
  }

  return {
    list(userId: string): Promise<CategoryRow[]> {
      return repo.listVisible(userId);
    },

    async create(userId: string, input: { name: string; kind: CategoryRow["kind"] }) {
      await assertNotSystemName(userId, input.kind, input.name);

      return rejectDuplicate(
        repo.insert({ ...input, userId, normalizedName: normalizeText(input.name) }),
      );
    },

    async rename(userId: string, id: string, name: string): Promise<CategoryRow> {
      const category = await assertEditable(deps.db, userId, id);

      // A duplicate made before this check keeps its name until the user changes it.
      if (normalizeText(name) !== category.normalizedName) {
        await assertNotSystemName(userId, category.kind, name);
      }

      const updated = await rejectDuplicate(
        repo.rename(userId, id, { name, normalizedName: normalizeText(name) }),
      );

      if (!updated) throw categoryNotFound();

      return updated;
    },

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
