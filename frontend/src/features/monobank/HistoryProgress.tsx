import { useTranslation } from "react-i18next";

import type { MonobankStatus } from "@/api/schemas.ts";
import { cn } from "@/lib/utils.ts";

import { SyncBar } from "./SyncBar.tsx";
import { useCountdown } from "./use-countdown.ts";
import type { SyncProgress } from "./view.ts";

type Account = MonobankStatus["accounts"][number];

export function HistoryProgress(props: {
  compact: boolean;
  accounts: readonly Account[];
  progress: SyncProgress | null;
  nextStatementAt: string | null;
}) {
  const { t, i18n } = useTranslation();

  const { progress, compact } = props;

  const known = progress !== null && progress.total > 0;

  const seconds = useCountdown(props.nextStatementAt);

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

        {known ? (
          <span className={cn("font-bold tabular-nums", compact ? "text-13" : "text-14")}>
            {t(compact ? "monobank.historyCard.requestsShort" : "monobank.historyCard.requests", {
              done: progress.done,
              total: progress.total,
            })}
            {progress.percent === null ? "" : ` · ${progress.percent}%`}
          </span>
        ) : null}
      </div>

      <SyncBar
        percent={known ? progress.percent : null}
        label={t("monobank.historyCard.title")}
        className={compact ? "h-2.5" : "h-3"}
      />

      <p className={cn("leading-normal text-muted-foreground", compact ? "text-12" : "text-13")}>
        {known
          ? t(compact ? "monobank.historyCard.textShort" : "monobank.historyCard.text", {
              left: t("monobank.historyCard.minutes", { count: progress.minutesLeft }),
            })
          : t("monobank.historyCard.textWaiting")}
      </p>

      {seconds > 0 ? (
        <p className={cn("text-muted-foreground tabular-nums", compact ? "text-12" : "text-13")}>
          {t("monobank.toast.nextRequest", { seconds })}
        </p>
      ) : null}

      {known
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
