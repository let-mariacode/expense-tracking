import { useTranslation } from "react-i18next";

import type { Category, TopExpenses } from "@/api/schemas.ts";
import { categoryOf, transactionTitle } from "@/features/transactions/view.ts";
import { formatMoney } from "@/lib/money.ts";
import { CARD } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { shortDay } from "./view.ts";

export function TopExpensesCard(props: {
  expenses: TopExpenses["expenses"] | undefined;
  categories: Category[];
  currency: string;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();

  const { expenses, categories, timezone } = props;

  const locale = i18n.language;

  return (
    <section
      aria-label={t("analytics.top.title")}
      className={cn(CARD, "grid flex-[2_1_20rem] content-start gap-1.5 p-6")}
    >
      <h2 className="mb-1.5 text-18 font-extrabold">{t("analytics.top.title")}</h2>

      {expenses?.length === 0 ? (
        <p className="text-14 text-muted-foreground">{t("analytics.top.empty")}</p>
      ) : null}

      <ol>
        {expenses?.map((entry, index) => (
          <li
            key={entry.transaction.id}
            className="flex items-center gap-3 border-t border-sidebar-border py-2.5"
          >
            <span className="w-7 text-13 font-bold text-muted-soft">{index + 1}</span>

            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate text-14 font-bold">
                {transactionTitle(entry.transaction, t)}
              </span>

              <span className="truncate text-12 text-muted-foreground">
                {[
                  categoryOf(entry.transaction, categories, t),
                  shortDay(entry.transaction.occurred_at, locale, timezone),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>

            <span className="text-14 font-bold tabular-nums">
              {formatMoney(entry.amount, props.currency, { locale, trimWhole: true })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
