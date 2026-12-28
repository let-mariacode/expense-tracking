import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { analyticsSummaryQueryOptions } from "@/features/analytics/queries.ts";
import { categoryShares, monthName, unmatchedRefunds } from "@/features/analytics/view.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { startOfMonth } from "@/lib/dates.ts";
import { compareAmounts, formatMoney, percentOf } from "@/lib/money.ts";
import { CARD } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

export function Spending({ today }: { today: string }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const { currency = "UAH" } = useDisplayCurrency();
  const categories = useQuery(categoriesQueryOptions(api));

  const summary = useQuery(
    analyticsSummaryQueryOptions(api, {
      from: startOfMonth(today),
      to: today,
      display_currency: currency,
      exclude_transfers: true,
    }),
  );

  if (!summary.data || !categories.data) return <Skeleton className="min-h-60 rounded-24" />;

  const display = summary.data.display_currency;

  const money = (amount: string) =>
    formatMoney(amount, display, { locale: i18n.language, trimWhole: true });

  const nameOf = (id: string | null) => {
    if (id === null) return t("analytics.uncategorized");

    const category = categories.data.find((candidate) => candidate.id === id);

    return category ? categoryName(category, t) : t("analytics.unknownCategory");
  };

  const shares = categoryShares(summary.data.expense_categories, nameOf, t("home.other"));

  const largest = shares.reduce(
    (max, share) => (compareAmounts(share.total, max) > 0 ? share.total : max),
    "0",
  );

  const refunded = unmatchedRefunds(summary.data.expense_categories);

  const month = t(
    `analytics.monthsNom.${monthName(today.slice(0, 7))}` as "analytics.monthsNom.m01",
  );

  const title = t("home.spending", {
    month: i18n.language === "uk" ? month.toLocaleLowerCase("uk") : month,
  });

  return (
    <section aria-label={title} className={cn(CARD, "flex min-w-0 flex-col gap-4 p-6")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-18 font-extrabold">{title}</h2>

        <span className="text-13 text-muted-foreground tabular-nums">
          {money(summary.data.total_expenses)}
        </span>
      </div>

      {shares.length === 0 ? (
        <p className="text-14 text-muted-foreground">{t("home.noSpending")}</p>
      ) : null}

      {shares.map((share) => (
        <div key={share.key} className="grid gap-1.75">
          <div className="flex justify-between gap-3 text-13 font-semibold">
            <span className="truncate">{share.name}</span>

            <span className="text-muted-foreground tabular-nums">{money(share.total)}</span>
          </div>

          <div aria-hidden className="h-2 overflow-hidden rounded-pill bg-sidebar-border">
            <div
              className={cn("h-full rounded-pill", share.swatch)}
              style={{ width: `${percentOf(share.total, largest) ?? "0"}%` }}
            />
          </div>
        </div>
      ))}

      {refunded === null ? null : (
        <p className="flex justify-between gap-3 text-13 text-muted-foreground">
          <span>{t("analytics.refunds")}</span>

          <span className="font-bold tabular-nums">{money(refunded)}</span>
        </p>
      )}
    </section>
  );
}
