import { useEffect, useRef, useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { cn } from "@/lib/utils.ts";

import { monobankQueryOptions } from "./queries.ts";
import { SyncBar } from "./SyncBar.tsx";
import { useCountdown } from "./use-countdown.ts";
import { syncProgress } from "./view.ts";

const DONE_VISIBLE_MS = 5000;

export function SyncToast() {
  const api = useApi();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mobile = useLayout() === "mobile";

  const status = useQuery(monobankQueryOptions(api));

  const progress =
    status.data?.connected && status.data.status === "active"
      ? syncProgress(status.data.accounts)
      : null;

  const running = progress !== null;

  const [wasRunning, setWasRunning] = useState(running);
  const [finished, setFinished] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // Adjusted while rendering: the finished state starts the moment the progress disappears.
  if (running !== wasRunning) {
    setWasRunning(running);
    setFinished(!running);
  }

  useEffect(() => {
    if (!finished) return;

    void invalidateMoney(queryClient);

    const timer = setTimeout(() => {
      setFinished(false);
      setDismissed(false);
    }, DONE_VISIBLE_MS);

    return () => clearTimeout(timer);
  }, [finished, queryClient]);

  const done = progress === null ? null : progress.done + progress.accounts.done;
  const lastDone = useRef<number | null>(null);

  useEffect(() => {
    if (done !== null && lastDone.current !== null && done !== lastDone.current) {
      void invalidateMoney(queryClient);
    }

    lastDone.current = done;
  }, [done, queryClient]);

  const seconds = useCountdown(running ? (status.data?.next_statement_at ?? null) : null);

  const rejected = status.data?.status === "invalid_token";

  if ((!running && !finished) || dismissed || status.data?.connected === false) return null;

  const failed = finished ? rejected : progress?.failed === true;

  // The latest transactions are fetched first, account by account, then the older history.
  const forward = progress !== null && progress.accounts.pending > 0;

  const percent = (() => {
    if (finished) return 100;

    if (progress === null) return null;

    if (!forward) return progress.percent;

    const { done: ready, total } = progress.accounts;

    return ready > 0 ? Math.floor((ready / total) * 100) : null;
  })();

  const text = (() => {
    if (finished) return t(rejected ? "monobank.errors.invalid_token" : "monobank.toast.doneText");

    if (failed) return t("monobank.accountError");

    if (forward) {
      return progress.accounts.done > 0
        ? t("monobank.toast.accounts", {
            done: progress.accounts.done,
            total: progress.accounts.total,
          })
        : t("monobank.toast.waiting");
    }

    return t("monobank.toast.progress", {
      done: progress?.done,
      total: progress?.total,
      left: t("monobank.historyCard.minutes", { count: progress?.minutesLeft ?? 1 }),
    });
  })();

  const title = (() => {
    if (failed) return t("monobank.toast.titleFailed");

    return t(finished ? "monobank.toast.titleDone" : "monobank.toast.title");
  })();

  return (
    <output
      aria-live="polite"
      className={cn(
        "fixed z-50 grid gap-2.5 rounded-20 border border-border-strong bg-card p-4 text-card-foreground shadow-panel animate-in fade-in-0 slide-in-from-bottom-2",
        mobile ? "inset-x-4 bottom-24" : "right-6 bottom-6 w-85",
      )}
    >
      <div className="flex items-center gap-2.5">
        {failed ? (
          <TriangleAlert aria-hidden className="size-4.5 shrink-0 text-danger-foreground" />
        ) : finished ? (
          <Check aria-hidden className="size-4.5 shrink-0 text-accent-icon" />
        ) : (
          <Loader2 aria-hidden className="size-4.5 shrink-0 animate-spin text-accent-icon" />
        )}

        <span className="min-w-0 flex-1 truncate text-14 font-extrabold">{title}</span>

        <button
          type="button"
          aria-label={t("monobank.toast.dismiss")}
          onClick={() => setDismissed(true)}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-hidden hover:bg-selected focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      {failed ? null : (
        <SyncBar percent={percent} label={t("monobank.toast.title")} className="h-2" />
      )}

      <p className="text-12 leading-normal text-muted-foreground">
        {!finished && seconds > 0 && percent === null && !failed
          ? t("monobank.toast.nextRequest", { seconds })
          : text}
      </p>

      {!finished && seconds > 0 && (percent !== null || failed) ? (
        <p className="text-12 leading-normal text-muted-foreground tabular-nums">
          {t("monobank.toast.nextRequest", { seconds })}
        </p>
      ) : null}
    </output>
  );
}
