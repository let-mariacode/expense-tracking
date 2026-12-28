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
