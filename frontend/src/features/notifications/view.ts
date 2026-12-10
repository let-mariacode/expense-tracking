import type { TFunction } from "i18next";
import type { NotificationKind } from "./notifications.tsx";

/** The symbol of each kind and its colours (text and a pale tint of the same colour). */
export const KIND_STYLE: Record<NotificationKind, { symbol: string; className: string }> = {
  success: { symbol: "✓", className: "bg-accent-from/14 text-accent-icon" },
  sync: { symbol: "⟳", className: "bg-accent-from/14 text-accent-icon" },
  error: { symbol: "!", className: "bg-destructive/14 text-destructive" },
  info: { symbol: "₴", className: "bg-muted-foreground/14 text-muted-foreground" },
};

const HOUR = 3_600_000;

/**
 * When it happened: "10 min ago" within the last 3 hours, then "today, 08:00" or "yesterday, 08:00",
 * then the date.
 */
export function formatWhen(iso: string, locale: string, now: number, t: TFunction): string {
  const at = new Date(iso);
  const age = now - at.getTime();

  if (age < 60_000) return t("notifications.justNow");

  if (age < 3 * HOUR) {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "narrow" });

    return age < HOUR
      ? format.format(-Math.floor(age / 60_000), "minute")
      : format.format(-Math.floor(age / HOUR), "hour");
  }

  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / (24 * HOUR),
  );

  if (days <= 1) {
    const day = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");

    return `${day}, ${time}`;
  }

  return `${at.toLocaleDateString(locale, { day: "numeric", month: "short" })}, ${time}`;
}
