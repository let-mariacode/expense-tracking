import type { TFunction } from "i18next";
import type { NotificationItem } from "./notifications.tsx";

const MINUTE = 60_000;

/** The four example notifications of the design; only used with VITE_MOCKS and in stories. */
export function mockNotifications(t: TFunction, now: number): NotificationItem[] {
  const eight = new Date(now);

  eight.setHours(8, 0, 0, 0);

  // "today, 08:00" when that was a while ago, otherwise a few hours back.
  const rates = now - eight.getTime() > 180 * MINUTE ? eight.getTime() : now - 210 * MINUTE;

  return [
    {
      id: "n-import",
      kind: "success",
      title: t("notifications.mock.importTitle"),
      text: t("notifications.mock.importText"),
      at: new Date(now - 10 * MINUTE).toISOString(),
      to: "/imports",
    },
    {
      id: "n-sync",
      kind: "sync",
      title: t("notifications.mock.syncTitle"),
      text: t("notifications.mock.syncText"),
      at: new Date(now - 35 * MINUTE).toISOString(),
      to: "/monobank",
    },
    {
      id: "n-error",
      kind: "error",
      title: t("notifications.mock.errorTitle"),
      text: t("notifications.mock.errorText"),
      at: new Date(now - 120 * MINUTE).toISOString(),
      to: "/monobank",
    },
    {
      id: "n-rates",
      kind: "info",
      title: t("notifications.mock.ratesTitle"),
      text: t("notifications.mock.ratesText"),
      at: new Date(rates).toISOString(),
    },
  ];
}
