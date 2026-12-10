import { Link } from "@tanstack/react-router";
import { Popover } from "radix-ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BellIcon } from "@/app/layouts/nav-icons.tsx";
import { cn } from "@/lib/utils.ts";
import { NotificationList } from "./NotificationList.tsx";
import { useNotifications } from "./notifications.tsx";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

const BUTTON =
  "relative flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground";

/** The dot on the bell while something is unread. */
function Dot() {
  return (
    <span
      aria-hidden
      className="absolute top-2 right-2.5 size-2.25 rounded-full border-2 border-card bg-primary"
    />
  );
}

function useLabel() {
  const { t } = useTranslation();
  const { unread } = useNotifications();

  return unread > 0
    ? `${t("shell.notifications")}, ${t("notifications.unreadCount", { count: unread })}`
    : t("shell.notifications");
}

/** Desktop and tablet: the bell opens a panel under it. */
export function NotificationBell() {
  const { t } = useTranslation();
  const { items, unread, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const label = useLabel();

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={label}
        className={cn(
          BUTTON,
          "data-[state=open]:border-thick data-[state=open]:border-primary",
          FOCUS,
        )}
      >
        <BellIcon className="size-5" />

        {unread > 0 ? <Dot /> : null}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={8}
          aria-label={t("notifications.title")}
          collisionPadding={16}
          className="z-50 w-100 overflow-hidden rounded-20 border border-border-strong bg-card text-card-foreground shadow-panel outline-hidden"
        >
          <div className="flex items-center justify-between gap-3 p-4">
            <h2 className="text-16 font-extrabold">{t("notifications.title")}</h2>

            {items.length > 0 ? (
              <button
                type="button"
                disabled={unread === 0}
                onClick={markAllRead}
                className={cn(
                  "rounded-8 text-13 font-bold text-accent-text disabled:opacity-40",
                  FOCUS,
                )}
              >
                {t("notifications.markAll")}
              </button>
            ) : null}
          </div>

          <NotificationList separator="top" onOpened={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Mobile: the bell goes to the notifications screen. */
export function NotificationBellLink() {
  const { unread } = useNotifications();
  const label = useLabel();

  return (
    <Link to="/notifications" aria-label={label} className={cn(BUTTON, FOCUS)}>
      <BellIcon className="size-5" />

      {unread > 0 ? <Dot /> : null}
    </Link>
  );
}
