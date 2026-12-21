import type { TFunction } from "i18next";

import type { ServerNotification } from "../../api/schemas.ts";

import type { NotificationItem } from "./notifications.tsx";

/** The server sends what happened and its numbers; the wording is chosen here. */
export function fromServer(
  notification: ServerNotification,
  t: TFunction,
  locale: string,
): NotificationItem {
  const { id, params, created_at: at } = notification;

  const base = { id, at };

  const text = (key: string) => String(params[key] ?? "");

  switch (notification.kind) {
    case "import_finished":
      return {
        ...base,
        kind: "success",
        title: t("notifications.server.importTitle"),
        text: t("notifications.server.importText", {
          filename: text("filename"),
          imported: text("imported"),
          duplicates: text("duplicates"),
          errors: text("errors"),
        }),
        to: "/imports",
      };

    case "import_failed":
      return {
        ...base,
        kind: "error",
        title: t("notifications.server.importFailedTitle"),
        text: t("notifications.server.importFailedText", { filename: text("filename") }),
        to: "/imports",
      };

    case "sync_done":
      return {
        ...base,
        kind: "sync",
        title: t("notifications.server.syncTitle"),
        text: t("notifications.server.syncText", { count: Number(params.imported ?? 0) }),
        to: "/monobank",
      };

    case "sync_failed":
      return {
        ...base,
        kind: "error",
        title: t("notifications.server.syncFailedTitle"),
        text:
          params.reason === "invalid_token"
            ? t("notifications.server.syncFailedToken")
            : t("notifications.server.syncFailedText"),
        to: "/monobank",
      };

    case "rates_updated":
      return {
        ...base,
        kind: "info",
        title: t("notifications.server.ratesTitle"),
        text: t("notifications.server.ratesText", {
          date: new Date(`${text("date")}T00:00:00Z`).toLocaleDateString(locale, {
            day: "numeric",
            month: "long",
            timeZone: "UTC",
          }),
        }),
      };
  }
}
