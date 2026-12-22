-- Custom SQL migration file, put your code below! --
-- The model may no longer answer "Other", and its names take their case from the description.
-- Suggestions saved before that are forgotten, so the next run asks again.
UPDATE "transactions" AS t SET "merchant_name" = NULL
FROM "merchant_cache" AS c
WHERE t."user_id" = c."user_id"
  AND t."merchant_key" = c."merchant_key"
  AND (CASE WHEN t."settlement_amount" < 0 THEN 'expense' ELSE 'income' END) = c."kind"
  AND t."counterparty_name" IS NULL
  AND t."merchant_name" = c."merchant_name"
  AND (
    c."merchant_name" = lower(c."merchant_name")
    OR c."category_id" IN (SELECT "id" FROM "categories" WHERE "slug" IN ('other_expense', 'other_income'))
  );--> statement-breakpoint
UPDATE "transactions" SET "category_id" = NULL, "category_source" = NULL
WHERE "category_source" = 'llm'
  AND "category_overridden" = false
  AND "category_id" IN (SELECT "id" FROM "categories" WHERE "slug" IN ('other_expense', 'other_income'));--> statement-breakpoint
DELETE FROM "merchant_cache"
WHERE "merchant_name" = lower("merchant_name")
  OR "category_id" IN (SELECT "id" FROM "categories" WHERE "slug" IN ('other_expense', 'other_income'));
