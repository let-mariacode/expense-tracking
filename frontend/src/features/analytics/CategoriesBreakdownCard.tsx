import { useTranslation } from "react-i18next";

import type { CategoryTotal } from "@/api/schemas.ts";
import { formatMoney } from "@/lib/money.ts";
import { CARD } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { monthWord } from "./month-word.ts";
import { categoryChanges, categoryShares, unmatchedRefunds } from "./view.ts";

export function CategoriesBreakdownCard(props: {
  totals: CategoryTotal[];
  previousTotals: CategoryTotal[] | undefined;
  nameOf(id: string | null): string;
  selected: string;
  previous: string;
  currency: string;
  mobile: boolean;
}) {
  const { t, i18n } = useTranslation();

  const { totals, previousTotals, nameOf, selected, previous, mobile } = props;

  const money = (amount: string) =>
    formatMoney(amount, props.currency, { locale: i18n.language, trimWhole: true });

  const shares = categoryShares(totals, nameOf, t("analytics.where.other"));

  const refunded = unmatchedRefunds(totals);

  const changes = previousTotals ? categoryChanges(totals, previousTotals) : [];

  const insight =
    changes.length > 0
      ? changes
          .map((change) =>
            change.direction === "same"
              ? `${nameOf(change.id)} ${t("analytics.where.same")}`
              : `${nameOf(change.id)} ${change.direction === "more" ? "+" : "−"}${change.percent}%`,
          )
          .join(", ")
      : null;

  return (
    <section
      aria-label={t("analytics.where.title")}
      className={cn(
        "grid content-start",
        mobile
          ? "gap-3.5 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[2_1_20rem] gap-4 p-6`,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className={cn("font-extrabold", mobile ? "text-16" : "text-18")}>
          {t("analytics.where.title")}
        </h2>

        {mobile ? null : (
          <span className="text-13 text-muted-foreground">
            {monthWord(t, selected, "monthsNom")}
          </span>
        )}
      </div>

      {shares.length === 0 ? (
        <p className="text-14 text-muted-foreground">{t("analytics.noExpenses")}</p>
      ) : (
        <>
          <div
            aria-hidden
            className={cn("flex gap-0.5 overflow-hidden rounded-pill", mobile ? "h-3" : "h-3.5")}
          >
            {shares.map((share) => (
              <span
                key={share.key}
                className={share.swatch}
                style={{
                  flexGrow: Number(share.percent) || 1,
                  flexBasis: 0,
                }}
              />
            ))}
          </div>

          <ul className={cn("grid", mobile ? "gap-2.5" : "gap-3")}>
            {shares.map((share) => (
              <li key={share.key} className="flex items-center gap-3">
                <span aria-hidden className={cn("size-3 shrink-0 rounded-4", share.swatch)} />

                <span
                  className={cn(
                    "min-w-0 flex-1 truncate font-bold",
                    mobile ? "text-13" : "text-14",
                  )}
                >
                  {share.name}
                </span>

                <span
                  className={cn(
                    "tabular-nums text-muted-foreground",
                    mobile ? "text-12" : "text-13",
                  )}
                >
                  {share.percent}%
                </span>

                <span
                  className={cn(
                    "text-right font-bold tabular-nums",
                    mobile ? "w-19 text-13" : "w-21 text-14",
                  )}
                >
                  {money(share.total)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {refunded === null ? null : (
        <p className="flex justify-between gap-3 text-13 text-muted-foreground">
          <span>{t("analytics.refunds")}</span>

          <span className="font-bold tabular-nums">{money(refunded)}</span>
        </p>
      )}

      {mobile || insight === null ? null : (
        <div className="mt-auto grid gap-1 rounded-14 bg-field px-4 py-3.5">
          <span className="text-12 font-semibold text-muted-foreground">
            {t("analytics.where.compare", { month: monthWord(t, previous, "monthsIns") })}
          </span>

          <span className="text-14 leading-normal font-bold">{insight}</span>
        </div>
      )}
    </section>
  );
}
