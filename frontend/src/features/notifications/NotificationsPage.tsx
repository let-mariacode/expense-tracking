import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils.ts";
import { NotificationList } from "./NotificationList.tsx";
import { useNotifications } from "./notifications.tsx";

/** The notifications as a screen of their own: where the mobile bell leads. */
export function NotificationsPage() {
  const { t } = useTranslation();
  const { unread, markAllRead } = useNotifications();

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-26 font-extrabold tracking-brand">{t("notifications.title")}</h1>

        <button
          type="button"
          disabled={unread === 0}
          onClick={markAllRead}
          className={cn(
            "rounded-8 text-13 font-bold text-accent-text disabled:opacity-40",
            "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
          )}
        >
          {t("notifications.allRead")}
        </button>
      </div>

      <section
        aria-label={t("notifications.title")}
        className="overflow-hidden rounded-22 border border-border bg-card"
      >
        <NotificationList separator="bottom" />
      </section>
    </div>
  );
}
