import { useTranslation } from "react-i18next";
import type { Category, Transaction, Wallet } from "@/api/schemas.ts";
import { cn } from "@/lib/utils.ts";
import { formatMoney } from "@/lib/money.ts";
import {
  avatarStyle,
  categoryOf,
  dayTotalLabel,
  groupByDay,
  initials,
  isIncome,
  transactionTitle,
  walletOf,
} from "./view.ts";

/** "Today, 8 December", "Yesterday, 7 December" or "6 December". */
function dayLabel(
  day: string,
  locale: string,
  t: (key: "transactions.today" | "transactions.yesterday") => string,
): string {
  const date = new Date(`${day}T00:00:00`);
  const text = date.toLocaleDateString(locale, { day: "numeric", month: "long" });
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((start.getTime() - date.getTime()) / 86_400_000);

  if (days === 0) return `${t("transactions.today")}, ${text}`;

  if (days === 1) return `${t("transactions.yesterday")}, ${text}`;

  return text;
}

/** Small pills next to a title: why the purchase deserves a look, and that it is divided. */
export function TransactionBadges(props: { transaction: Transaction }) {
  const { t } = useTranslation();
  const { merchant_flag: flag, splits, status, transfer_hint: transferHint } = props.transaction;

  if (flag === null && splits.length === 0 && status === "posted" && !transferHint) return null;

  const pill = "shrink-0 rounded-pill px-2 py-0.5 text-11 font-bold";

  return (
    <>
      {status === "pending" ? (
        <span className={cn(pill, "border border-border text-chip-foreground")}>
          {t("transactions.pendingBadge")}
        </span>
      ) : null}

      {transferHint ? (
        <span className={cn(pill, "bg-accent-from/10 text-accent-text")}>
          {t("transactions.transfer.hintBadge")}
        </span>
      ) : null}

      {flag ? (
        <span
          className={cn(
            pill,
            flag === "unclear"
              ? "bg-warning/13 text-warning"
              : "bg-accent-from/10 text-accent-text",
          )}
        >
          {t(`transactions.flags.${flag}`)}
        </span>
      ) : null}

      {splits.length > 0 ? (
        <span className={cn(pill, "border border-border text-chip-foreground")}>
          {t("transactions.splitBadge", { count: splits.length })}
        </span>
      ) : null}
    </>
  );
}

export function TransactionAmount(props: {
  transaction: Transaction;
  className?: string;
  convertedClassName?: string;
}) {
  const { t, i18n } = useTranslation();
  const { transaction } = props;
  const money = (amount: string, currency: string) =>
    formatMoney(amount, currency, { locale: i18n.language, signDisplay: "exceptZero" });

  const { converted: conversion } = transaction;

  const converted =
    conversion?.status === "ok" && conversion.currency !== transaction.settlement_currency
      ? money(conversion.amount, conversion.currency)
      : null;

  return (
    <span className="grid justify-items-end gap-0.5 tabular-nums">
      <span
        className={cn(
          "font-bold",
          isIncome(transaction) && transaction.transfer_transaction_id === null && "text-income",
          props.className,
        )}
      >
        {money(transaction.settlement_amount, transaction.settlement_currency)}
      </span>

      {converted ? (
        <span className={cn("text-muted-soft", props.convertedClassName)}>≈ {converted}</span>
      ) : null}

      {conversion?.status === "rate_unavailable" ? (
        <span
          className={cn("text-amber-700 dark:text-amber-400", props.convertedClassName)}
          title={t(`conversion.reasons.${conversion.reason}`)}
        >
          {t("conversion.unavailable", { currency: conversion.currency })}
        </span>
      ) : null}
    </span>
  );
}

/** Transactions grouped by day; every row is a button that selects it. */
export function TransactionList(props: {
  rows: readonly Transaction[];
  wallets: readonly Wallet[];
  categories: readonly Category[];
  selectedId: string | undefined;
  onSelect(transaction: Transaction): void;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const compact = props.compact === true;

  return (
    <div>
      {groupByDay(props.rows).map((group) => (
        <section key={group.day} aria-label={group.day}>
          <div
            className={cn(
              "flex items-baseline justify-between gap-3 text-12 font-bold tracking-wide text-muted-soft uppercase",
              compact ? "pt-4 pb-1 pl-0.5 text-11" : "pt-4 pb-2",
            )}
          >
            <h2>{dayLabel(group.day, i18n.language, t)}</h2>

            <span className="tabular-nums">
              {dayTotalLabel(group.rows, i18n.language, t("transactions.and"))}
            </span>
          </div>

          <ul>
            {group.rows.map((transaction) => {
              const title = transactionTitle(transaction, t);
              const category = categoryOf(transaction, props.categories, t);
              const wallet = walletOf(transaction, props.wallets);

              return (
                <li key={transaction.id} className={compact ? undefined : "-mx-3"}>
                  <button
                    type="button"
                    aria-pressed={props.selectedId === transaction.id}
                    onClick={() => props.onSelect(transaction)}
                    className={cn(
                      "flex w-full items-center border-t border-sidebar-border text-left text-foreground outline-hidden hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:bg-row-selected",
                      compact
                        ? "gap-3 py-2.75 first:border-t-0"
                        : "gap-3.5 rounded-14 p-3 first:border-t-0",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex shrink-0 items-center justify-center font-extrabold",
                        compact ? "size-9.5 rounded-12 text-12" : "size-10 rounded-13 text-13",
                        avatarStyle(title),
                      )}
                    >
                      {initials(title)}
                    </span>

                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={cn("truncate font-bold", compact ? "text-14" : "text-15")}>
                          {title}
                        </span>

                        <TransactionBadges transaction={transaction} />
                      </span>

                      <span
                        className={cn(
                          "truncate text-muted-foreground",
                          compact ? "text-12" : "text-13",
                        )}
                      >
                        {[
                          transaction.transfer_transaction_id === null
                            ? category
                            : t("transactions.transfer.badge"),
                          wallet?.name,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>

                    <TransactionAmount
                      transaction={transaction}
                      className={compact ? "text-14" : "text-15"}
                      convertedClassName={compact ? "text-11" : "text-12"}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
