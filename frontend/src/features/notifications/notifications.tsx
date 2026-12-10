import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { mockNotifications } from "./mock.ts";

export type NotificationKind = "success" | "sync" | "error" | "info";

/** Where a notification leads when it is opened; none when there is nothing to open. */
export type NotificationTarget = "/imports" | "/monobank";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  text: string;
  /** ISO time the event happened. */
  at: string;
  to?: NotificationTarget;
}

export interface NotificationsState {
  items: readonly NotificationItem[];
  /** Ids already opened. */
  read: ReadonlySet<string>;
  unread: number;
  markRead(id: string): void;
  markAllRead(): void;
}

const EMPTY: NotificationsState = {
  items: [],
  read: new Set(),
  unread: 0,
  markRead: () => undefined,
  markAllRead: () => undefined,
};

const NotificationsContext = createContext<NotificationsState>(EMPTY);

/** Lets stories and tests supply the notifications without touching the app; unset in the app. */
export const NotificationsSourceContext = createContext<readonly NotificationItem[] | undefined>(
  undefined,
);

/**
 * The one place the app gets notifications from. The backend has no notifications API yet, so
 * the list is empty, except with VITE_MOCKS=true (and in stories and tests, which pass `items`).
 * Read marks live in memory only: nothing is stored or sent.
 */
export function NotificationsProvider(props: {
  children: ReactNode;
  items?: readonly NotificationItem[];
}) {
  const { t } = useTranslation();
  const injected = useContext(NotificationsSourceContext);
  const [now] = useState(() => Date.now());
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());

  const items = useMemo<readonly NotificationItem[]>(
    () =>
      props.items ??
      injected ??
      (import.meta.env.VITE_MOCKS === "true" ? mockNotifications(t, now) : []),
    [props.items, injected, t, now],
  );

  const value = useMemo<NotificationsState>(
    () => ({
      items,
      read,
      unread: items.filter((item) => !read.has(item.id)).length,
      markRead: (id) => setRead((current) => new Set(current).add(id)),
      markAllRead: () => setRead(new Set(items.map((item) => item.id))),
    }),
    [items, read],
  );

  return <NotificationsContext value={value}>{props.children}</NotificationsContext>;
}

export function useNotifications(): NotificationsState {
  return useContext(NotificationsContext);
}
