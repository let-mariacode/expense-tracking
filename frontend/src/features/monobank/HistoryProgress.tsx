import { useTranslation } from "react-i18next";
import type { MonobankStatus } from "@/api/schemas.ts";
import { cn } from "@/lib/utils.ts";

type Account = MonobankStatus["accounts"][number];

/** Months loaded so far; the backend does not report this yet, so the page leaves it out. */
export interface HistoryProgressValue {
  done: number;
  total: number;
  minutesTotal: number;
  minutesLeft: number;
}

/**
 * The "Loading history" card. With a progress value it shows the month count, the bar and the
 * estimate; without one (what the backend gives today) it shows a busy bar and, per account,
 * how far back the history has come.
 */
export function HistoryProgress(props: {
  compact: boolean;
  accounts: readonly Account[];
  progress?: HistoryProgressValue | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { progress, compact } = props;

  const share = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : null;

  return (
    <section
      className={cn(
        "grid border border-border bg-card",
        compact ? "gap-2.5 rounded-22 p-4.5" : "gap-3.5 rounded-24 p-6",
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={cn("font-extrabold", compact ? "text-16" : "text-18")}>
          {t("monobank.historyCard.title")}
        </h2>

        {progress ? (
          <span className={cn("font-bold tabular-nums", compact ? "text-13" : "text-14")}>
            {compact
              ? t("monobank.historyCard.monthsShort", {
                  done: progress.done,
                  total: progress.total,
                })
              : t("monobank.historyCard.months", { done: progress.done, count: progress.total })}
          </span>
        ) : null}
      </div>

      <progress
        className="sr-only"
        aria-label={t("monobank.historyCard.title")}
        max={100}
        {...(share === null ? {} : { value: share })}
      />

      <div
        aria-hidden
        className={cn("overflow-hidden rounded-pill bg-sidebar-border", compact ? "h-2.5" : "h-3")}
      >
        <div
          className={cn(
            "h-full rounded-pill bg-linear-to-r from-accent-from to-accent-to",
            share === null && "w-1/3 animate-pulse",
          )}
          {...(share === null ? {} : { style: { width: `${share}%` } })}
        />
      </div>

      <p className={cn("leading-normal text-muted-foreground", compact ? "text-12" : "text-13")}>
        {progress
          ? t(compact ? "monobank.historyCard.textShort" : "monobank.historyCard.text", {
              total: t("monobank.historyCard.minutes", { count: progress.minutesTotal }),
              left: t("monobank.historyCard.minutes", { count: progress.minutesLeft }),
            })
          : t("monobank.historyCard.textWaiting")}
      </p>

      {progress
        ? null
        : props.accounts.map((account) => (
            <p
              key={account.wallet_id}
              className={cn("text-muted-soft", compact ? "text-12" : "text-13")}
            >
              {account.wallet_name}:{" "}
              {t("monobank.loadingHistory", {
                time: new Date(account.history_from).toLocaleString(i18n.language),
              })}
            </p>
          ))}
    </section>
  );
}
