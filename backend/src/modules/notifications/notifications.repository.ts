import { and, desc, eq, isNull, lt, ne, or, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  notifications,
  users,
  wallets,
  type NotificationRow,
} from "../../infrastructure/database/schema/index.js";

export const LIST_LIMIT = 50;

export const KEEP_DAYS = 90;

type Params = NotificationRow["params"];

export function createNotificationsRepository(db: Database) {
  // Old rows go when a new one arrives, so no separate clean-up job is needed.
  const prune = (userId: string) =>
    db
      .delete(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          lt(notifications.createdAt, sql`now() - make_interval(days => ${KEEP_DAYS})`),
        ),
      );

  return {
    list(userId: string): Promise<NotificationRow[]> {
      return db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, userId))
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(LIST_LIMIT);
    },

    /** False when the user has no such notification. */
    async markRead(userId: string, id: string): Promise<boolean> {
      const rows = await db
        .update(notifications)
        .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
        .where(and(eq(notifications.userId, userId), eq(notifications.id, id)))
        .returning({ id: notifications.id });

      return rows.length > 0;
    },

    async markAllRead(userId: string): Promise<void> {
      await db
        .update(notifications)
        .set({ readAt: sql`now()` })
        .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    },

    /** One notification per key, however often the event is reported. */
    async addOnce(
      userId: string,
      kind: NotificationRow["kind"],
      params: Params,
      dedupeKey: string,
    ): Promise<void> {
      await prune(userId);

      await db
        .insert(notifications)
        .values({ userId, kind, params, dedupeKey })
        .onConflictDoNothing();
    },

    /**
     * Keeps one unread notification of a kind: a repeat of the event updates it and moves it to
     * the top instead of adding another.
     */
    async addOrMerge(
      userId: string,
      kind: NotificationRow["kind"],
      merge: (previous: Params | undefined) => Params,
    ): Promise<void> {
      await prune(userId);

      const [unread] = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.kind, kind),
            isNull(notifications.readAt),
          ),
        )
        .limit(1);

      if (!unread) {
        await db.insert(notifications).values({ userId, kind, params: merge(undefined) });

        return;
      }

      await db
        .update(notifications)
        .set({ params: merge(unread.params), createdAt: sql`now()` })
        .where(eq(notifications.id, unread.id));
    },

    /**
     * Tells everyone who deals with a foreign currency that the day's rates are in. Only the
     * newest of these is kept.
     */
    async addRatesUpdated(date: string): Promise<void> {
      const key = `rates:${date}`;

      await db
        .delete(notifications)
        .where(and(eq(notifications.kind, "rates_updated"), ne(notifications.dedupeKey, key)));

      const concerned = await db
        .selectDistinct({ id: users.id })
        .from(users)
        .leftJoin(wallets, eq(wallets.userId, users.id))
        .where(
          or(
            ne(users.baseCurrency, "UAH"),
            and(ne(wallets.currency, "UAH"), isNull(wallets.archivedAt)),
          ),
        );

      if (concerned.length === 0) return;

      await db
        .insert(notifications)
        .values(
          concerned.map(({ id }) => ({
            userId: id,
            kind: "rates_updated" as const,
            params: { date },
            dedupeKey: key,
          })),
        )
        .onConflictDoNothing();
    },
  };
}

/** A notification is never worth failing the work it reports on. */
export async function notifySafely(
  logger: { warn(details: object, message: string): void },
  send: () => Promise<void>,
): Promise<void> {
  try {
    await send();
  } catch (err) {
    logger.warn({ err: { message: (err as Error).message } }, "Notification was not saved");
  }
}
