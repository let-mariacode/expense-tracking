import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";

import { fromServer } from "./from-server.ts";
import { mockNotifications } from "./mock.ts";
import { notificationsQueryKey, notificationsQueryOptions } from "./queries.ts";

export type NotificationKind = "success" | "sync" | "error" | "info";

export type NotificationTarget = "/imports" | "/monobank";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  text: string;
  at: string;
  to?: NotificationTarget;
}

export interface NotificationsState {
  items: readonly NotificationItem[];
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

export const NotificationsSourceContext = createContext<readonly NotificationItem[] | undefined>(
  undefined,
);

export function NotificationsProvider(props: {
  children: ReactNode;
  items?: readonly NotificationItem[];
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const injected = useContext(NotificationsSourceContext);
  const [now] = useState(() => Date.now());
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());

  const fixed = props.items ?? injected;
  const mocked = import.meta.env.VITE_MOCKS === "true";

  const server = useQuery({
    ...notificationsQueryOptions(api),
    enabled: fixed === undefined && !mocked,
  });

  const items = useMemo<readonly NotificationItem[]>(() => {
    if (fixed) return fixed;

    if (mocked) return mockNotifications(t, now);

    return (server.data?.notifications ?? []).map((item) => fromServer(item, t, i18n.language));
  }, [fixed, mocked, server.data, t, i18n.language, now]);

  const onServer = fixed === undefined && !mocked;

  const save = useMutation({
    mutationFn: (id: string | null) =>
      id === null ? api.markAllNotificationsRead() : api.markNotificationRead(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationsQueryKey }),
  });

  const { mutate } = save;

  const value = useMemo<NotificationsState>(() => {
    // Read on this screen counts at once, before the server has answered.
    const seen = new Set(read);

    for (const item of server.data?.notifications ?? []) if (item.read) seen.add(item.id);

    return {
      items,
      read: seen,
      unread: items.filter((item) => !seen.has(item.id)).length,

      markRead: (id) => {
        setRead((current) => new Set(current).add(id));

        if (onServer && !seen.has(id)) mutate(id);
      },

      markAllRead: () => {
        setRead(new Set(items.map((item) => item.id)));

        if (onServer) mutate(null);
      },
    };
  }, [items, read, server.data, onServer, mutate]);

  return <NotificationsContext value={value}>{props.children}</NotificationsContext>;
}

export function useNotifications(): NotificationsState {
  return useContext(NotificationsContext);
}
