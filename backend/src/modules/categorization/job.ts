import { mccInfo } from "./mcc-reference.js";
import { and, asc, eq, isNotNull, isNull, ne, notExists, sql } from "drizzle-orm";
import type { Logger } from "pino";
import { z } from "zod";
import type { Database } from "../../infrastructure/database/client.js";
import {
  categories,
  merchantCache,
  transactions,
} from "../../infrastructure/database/schema/index.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { applyCategories, applyFlags, merchantRows, type CategoryKind } from "./apply.js";
import { ClassifierError, type CategoryClassifier, type Classification } from "./classifier.js";
import { looksPersonal } from "./merchant.js";

export const CATEGORIZE_JOB = "categorization.run";

/** Rows given their first look per run. */
const BACKFILL_LIMIT = 500;

/** Merchants asked about per run, which caps the request rate to the model. */
export const MERCHANTS_PER_RUN = 10;

export const categorizeSchedule: RecurringJob = {
  schedulerId: "categorization.tick",
  queue: QUEUES.categorization,
  jobName: CATEGORIZE_JOB,
  data: {},
  repeat: { every: 60_000 },
};

/** "Grocery, Retail Outlet Services": what a code means, for the model. */
function describeMcc(mcc: string | null): string | null {
  const info = mccInfo(mcc);

  return info ? `${info.nameEn}, ${info.groupNameEn}` : null;
}

/** Uncategorized merchants the model has not answered about yet. */
function unanswered(db: Database) {
  const kind = sql<CategoryKind>`CASE WHEN ${transactions.settlementAmount} < 0 THEN 'expense' ELSE 'income' END`;

  return db
    .select({
      userId: transactions.userId,
      key: sql<string>`${transactions.merchantKey}`,
      kind,
      mcc: sql<string | null>`min(${transactions.mcc})`,
    })
    .from(transactions)
    .where(
      and(
        isNotNull(transactions.merchantKey),
        ne(transactions.merchantKey, ""),
        isNull(transactions.categoryId),
        isNull(transactions.deletedAt),
        isNull(transactions.transferTransactionId),
        eq(transactions.categoryOverridden, false),
        notExists(
          db
            .select({ one: sql`1` })
            .from(merchantCache)
            .where(
              and(
                eq(merchantCache.userId, transactions.userId),
                eq(merchantCache.merchantKey, transactions.merchantKey),
                eq(merchantCache.kind, kind),
              ),
            ),
        ),
      ),
    )
    .groupBy(transactions.userId, transactions.merchantKey, sql`3`)
    .orderBy(sql`max(${transactions.createdAt}) DESC`)
    .limit(MERCHANTS_PER_RUN);
}

/**
 * One run: the first look at rows nothing has categorized yet (older data),
 * then the model for merchants no other layer could place. Safe to repeat.
 * An unreachable model ends the run; the next one picks up where it stopped.
 */
export async function runCategorization(
  db: Database,
  classifier: CategoryClassifier | undefined,
  logger: Pick<Logger, "warn">,
): Promise<{ checked: number; asked: number }> {
  const fresh = await db
    .select()
    .from(transactions)
    .where(isNull(transactions.merchantKey))
    .orderBy(asc(transactions.createdAt))
    .limit(BACKFILL_LIMIT);

  await applyCategories(db, fresh);

  // Rows from before flags existed: flag only, categories stay as they are.
  await applyFlags(
    db,
    await db
      .select()
      .from(transactions)
      .where(and(isNull(transactions.merchantFlag), isNotNull(transactions.merchantKey)))
      .orderBy(asc(transactions.createdAt))
      .limit(BACKFILL_LIMIT),
  );

  if (!classifier) return { checked: fresh.length, asked: 0 };

  // Only system categories: the names of the user's own are not sent out.
  const system = await db.select().from(categories).where(isNull(categories.userId));
  let asked = 0;

  for (const { userId, key, kind, mcc } of await unanswered(db)) {
    const options = system.filter((category) => category.kind === kind);
    let answer: Classification = { categorySlug: null, merchantName: null };

    if (!looksPersonal(key)) {
      try {
        asked++;

        answer = await classifier.classify({
          merchant: key,
          mcc,
          mccDescription: describeMcc(mcc),
          direction: kind,
          categorySlugs: options.map((category) => category.slug as string),
        });
      } catch (err) {
        if (!(err instanceof ClassifierError)) throw err;

        // Never the merchant text in the log.
        logger.warn({ code: err.code, message: err.message }, "Categorization request failed");

        if (err.code === "unavailable") break;
      }
    }

    await db
      .insert(merchantCache)
      .values({
        userId,
        merchantKey: key,
        kind,
        categoryId: options.find((c) => c.slug === answer.categorySlug)?.id ?? null,
        merchantName: answer.merchantName,
        provider: classifier.provider,
      })
      .onConflictDoNothing();

    await applyCategories(db, await merchantRows(db, userId, key, kind));
  }

  return { checked: fresh.length, asked };
}

export function categorizeJob(deps: {
  db: Database;
  classifier: CategoryClassifier | undefined;
}): RegisteredJob {
  return defineJob({
    name: CATEGORIZE_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      return runCategorization(deps.db, deps.classifier, logger);
    },
  });
}
