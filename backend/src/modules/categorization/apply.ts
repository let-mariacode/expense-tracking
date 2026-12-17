import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  categories,
  merchantCache,
  merchantRules,
  transactions,
  type TransactionRow,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import { merchantFlag, type MerchantFlag } from "./flags.js";
import { categoryOfMcc } from "./mcc.js";
import { merchantKey, ruleKey } from "./merchant.js";

export type CategoryKind = "income" | "expense";

export const kindOf = (row: Pick<TransactionRow, "settlementAmount">): CategoryKind =>
  new Decimal(row.settlementAmount).isNegative() ? "expense" : "income";

type Source = NonNullable<TransactionRow["categorySource"]>;

interface Decision {
  key: string;
  categoryId: string | null;
  source: Source | null;
  merchantName: string | null;
  flag: MerchantFlag;
}

export interface CategoryChange {
  before: TransactionRow;
  categoryId: string | null;
}

const lookupKey = (userId: string, key: string, kind: CategoryKind) =>
  JSON.stringify([userId, key, kind]);

/**
 * The layers that need no network, in order of precedence: the user's merchant
 * rule, the MCC, a cached model answer.
 */
async function decide(db: Database, rows: TransactionRow[]): Promise<Map<string, Decision>> {
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const keys = [...new Set(rows.map((row) => merchantKey(row.description)).filter(Boolean))];
  // A rule is stored under the first word of a merchant key, so both are looked up.
  const ruleKeys = [...new Set([...keys, ...keys.map(ruleKey)])];

  const rules = keys.length
    ? await db
        .select()
        .from(merchantRules)
        .where(
          and(inArray(merchantRules.userId, userIds), inArray(merchantRules.merchantKey, ruleKeys)),
        )
    : [];

  const cached = keys.length
    ? await db
        .select()
        .from(merchantCache)
        .where(
          and(inArray(merchantCache.userId, userIds), inArray(merchantCache.merchantKey, keys)),
        )
    : [];

  const system = await db
    .select({ id: categories.id, slug: categories.slug })
    .from(categories)
    .where(isNotNull(categories.slug));

  const idOfSlug = new Map(system.map((category) => [category.slug, category.id]));

  const ruleOf = new Map(rules.map((r) => [lookupKey(r.userId, r.merchantKey, r.kind), r]));
  const cacheOf = new Map(cached.map((c) => [lookupKey(c.userId, c.merchantKey, c.kind), c]));

  return new Map(
    rows.map((row) => {
      const key = merchantKey(row.description);
      const kind = kindOf(row);
      // The exact key wins over the first-word one.
      const rule =
        ruleOf.get(lookupKey(row.userId, key, kind)) ??
        ruleOf.get(lookupKey(row.userId, ruleKey(key), kind));
      const answer = cacheOf.get(lookupKey(row.userId, key, kind));
      const merchantName = row.merchantName ?? answer?.merchantName ?? null;

      // MCC codes describe purchases, so they say nothing about money coming in.
      const slug = kind === "expense" ? categoryOfMcc(row.mcc) : undefined;
      const mccCategory = slug ? idOfSlug.get(slug) : undefined;

      const [categoryId, source]: [string | null, Source | null] = rule
        ? [rule.categoryId, "merchant_rule"]
        : mccCategory
          ? [mccCategory, "mcc"]
          : answer?.categoryId
            ? [answer.categoryId, "llm"]
            : [null, null];

      const flag = merchantFlag({
        merchantKey: key,
        mcc: row.mcc,
        merchantName,
        source: row.source,
        settlementAmount: row.settlementAmount,
      });

      return [row.id, { key, categoryId, source, merchantName, flag }];
    }),
  );
}

/**
 * Categorizes rows without calling the model, and records their merchant key.
 * A category the user chose by hand is never touched. Returns the rows whose
 * category changed, as they were before.
 *
 * Pass the Drizzle transaction when the caller needs it to be atomic.
 */
export async function applyCategories(
  db: Database,
  rows: TransactionRow[],
): Promise<CategoryChange[]> {
  if (rows.length === 0) return [];

  const decisions = await decide(db, rows);

  // One UPDATE per distinct result, not one per row.
  const groups = new Map<string, { decision: Decision; ids: string[] }>();

  for (const row of rows) {
    const decision = decisions.get(row.id) as Decision;
    const signature = JSON.stringify(decision);
    const group = groups.get(signature) ?? { decision, ids: [] };

    group.ids.push(row.id);
    groups.set(signature, group);
  }

  const chosen = sql`${transactions.categoryOverridden}`;

  for (const { decision, ids } of groups.values()) {
    await db
      .update(transactions)
      .set({
        merchantKey: decision.key,
        merchantName: decision.merchantName,
        merchantFlag: decision.flag,
        // Checked in the statement itself: the user may have chosen meanwhile.
        categoryId: sql`CASE WHEN ${chosen} THEN ${transactions.categoryId} ELSE ${decision.categoryId}::uuid END`,
        categorySource: sql`CASE WHEN ${chosen} THEN ${transactions.categorySource} ELSE ${decision.source}::text END`,
      })
      .where(inArray(transactions.id, ids));
  }

  return rows.flatMap((row) => {
    const { categoryId } = decisions.get(row.id) as Decision;

    return row.categoryOverridden || row.categoryId === categoryId
      ? []
      : [{ before: row, categoryId }];
  });
}

/**
 * Gives rows that were stored before flags existed their first flag, without
 * touching categories (a rule deleted earlier must not bring a category back).
 */
export async function applyFlags(db: Database, rows: TransactionRow[]): Promise<void> {
  const groups = new Map<MerchantFlag, string[]>();

  for (const row of rows) {
    const flag = merchantFlag({
      merchantKey: row.merchantKey ?? merchantKey(row.description),
      mcc: row.mcc,
      merchantName: row.merchantName,
      source: row.source,
      settlementAmount: row.settlementAmount,
    });

    groups.set(flag, [...(groups.get(flag) ?? []), row.id]);
  }

  for (const [flag, ids] of groups) {
    await db.update(transactions).set({ merchantFlag: flag }).where(inArray(transactions.id, ids));
  }
}

/** Categorizes freshly stored rows by id. */
export async function applyCategoriesById(db: Database, ids: string[]): Promise<void> {
  if (ids.length === 0) return;

  const rows = await db.select().from(transactions).where(inArray(transactions.id, ids));

  await applyCategories(db, rows);
}

/** One user's transactions of a merchant, in one direction, not categorized by hand. */
export function merchantRows(db: Database, userId: string, key: string, kind: CategoryKind) {
  return db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        // The key itself or a longer key that starts with it as whole words.
        or(
          eq(transactions.merchantKey, key),
          sql`starts_with(${transactions.merchantKey}, ${`${key} `})`,
        ),
        eq(transactions.categoryOverridden, false),
        kind === "expense"
          ? sql`${transactions.settlementAmount} < 0`
          : sql`${transactions.settlementAmount} >= 0`,
      ),
    );
}
