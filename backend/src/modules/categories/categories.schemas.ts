import { z } from "zod";
import { CATEGORY_KINDS, type CategoryRow } from "../../infrastructure/database/schema/index.js";
import { nameSchema } from "../../shared/validation/text.js";

export const createCategoryBodySchema = z
  .object({ name: nameSchema(50), kind: z.enum(CATEGORY_KINDS) })
  .strict();

/** Only the name can change; a different kind means a different category. */
export const updateCategoryBodySchema = z.object({ name: nameSchema(50) }).strict();

export const categoryResponseSchema = z.object({
  id: z.uuid(),
  kind: z.enum(CATEGORY_KINDS),
  is_system: z.boolean(),
  slug: z.string().nullable().describe("Stable identifier of a system category"),
  name: z.string().nullable().describe("Name of a user category"),
});

export type CategoryResponse = z.infer<typeof categoryResponseSchema>;

export function toCategoryResponse(category: CategoryRow): CategoryResponse {
  return {
    id: category.id,
    kind: category.kind,
    is_system: category.userId === null,
    slug: category.slug,
    name: category.name,
  };
}
