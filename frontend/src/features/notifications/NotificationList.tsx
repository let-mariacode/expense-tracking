import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils.ts";
import { useNotifications, type NotificationItem } from "./notifications.tsx";
import { formatWhen, KIND_STYLE } from "./view.ts";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid -outline-offset-2 focus-visible:outline-ring";

/**
 * The notifications, newest first as given. Opening one marks it read and, when it has a
 * place to go, goes there. `separator` is which edge carries the line between items: the
 * desktop panel draws it on top, the mobile screen below.
 */
export function NotificationList(props: { separator: "top" | "bottom"; onOpened?: () => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { items, read, markRead } = useNotifications();
  // Taken when the list appears, so the times do not jump while it is open.
  const [now] = useState(() => Date.now());

  if (items.length === 0) {
    return <p className="px-4 py-5 text-13 text-muted-soft">{t("notifications.empty")}</p>;
  }

  function open(item: NotificationItem) {
    markRead(item.id);
    props.onOpened?.();

    if (item.to) void navigate({ to: item.to });
  }

  return (
    <ul>
      {items.map((item) => {
        const unread = !read.has(item.id);
        const style = KIND_STYLE[item.kind];

        return (
          <li
            key={item.id}
            className={cn(
              "border-sidebar-border",
              props.separator === "top" ? "border-t" : "border-b",
              unread && "bg-accent-from/4",
            )}
          >
            <button
              type="button"
              onClick={() => open(item)}
              className={cn("flex w-full gap-3 px-4 py-3.5 text-left", FOCUS)}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-12 font-extrabold",
                  style.className,
                )}
              >
                {style.symbol}
              </span>

              <span className="grid min-w-0 flex-1 gap-0.75">
                <span className="text-14 font-bold">{item.title}</span>

                <span className="text-13 leading-snug text-muted-foreground">{item.text}</span>

                <span className="text-12 text-muted-soft">
                  {formatWhen(item.at, i18n.language, now, t)}
                </span>
              </span>

              {unread ? (
                <>
                  <span aria-hidden className="mt-1.5 size-2 flex-none rounded-full bg-primary" />

                  <span className="sr-only">{t("notifications.unreadMark")}</span>
                </>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
