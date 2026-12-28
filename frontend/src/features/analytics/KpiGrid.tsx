import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

import type { ShellLayout } from "@/app/layouts/use-layout.ts";
import { divideAmount, formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { monthWord } from "./month-word.ts";
import { movement, savingsRate, type Direction } from "./view.ts";

function MovementNote(props: {
  kind: "expenses" | "income";
  direction: Direction;
  percent: string;
  month: string;
  short: boolean;
}) {
  const { t } = useTranslation();

  if (props.direction === "same") {
    return <p className="text-12 font-bold text-muted-foreground">{t("analytics.kpi.same")}</p>;
  }

  const good = props.kind === "expenses" ? props.direction === "less" : props.direction === "more";

  const key = props.short
    ? props.direction === "less"
      ? "expLessShort"
      : "expMoreShort"
    : props.kind === "expenses"
      ? props.direction === "less"
        ? "expLess"
        : "expMore"
      : props.direction === "less"
        ? "incLess"
        : "incMore";

  return (
    <p
      className={cn(
        "font-bold",
        props.short ? "text-11" : "text-12",
        good ? "text-accent-text" : "text-danger-foreground",
      )}
    >
      {t(`analytics.kpi.${key}`, { n: props.percent, month: props.month })}
    </p>
  );
}

function Kpi(props: { label: string; value: string; compact: boolean; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "grid content-start gap-1.5 border border-border bg-card",
        props.compact ? "rounded-18 px-4 py-3.5" : "rounded-20 px-5 py-4.5",
      )}
    >
      <span
        className={cn("font-semibold text-muted-foreground", props.compact ? "text-12" : "text-13")}
      >
        {props.label}
      </span>

      <span className={cn("font-extrabold tabular-nums", props.compact ? "text-18" : "text-24")}>
        {props.value}
      </span>

      {props.children}
    </div>
  );
}

export function KpiGrid(props: {
  layout: ShellLayout;
  selected: string;
  previous: string;
  income: string;
  expenses: string;
  previousTotals: { total_income: string; total_expenses: string } | undefined;
  days: number;
  currency: string;
}) {
  const { t, i18n } = useTranslation();

  const { income, expenses, selected, previous, days } = props;

  const mobile = props.layout === "mobile";
  const desktop = props.layout === "desktop";

  const money = (amount: string) =>
    formatMoney(amount, props.currency, { locale: i18n.language, trimWhole: true });

  const saved = savingsRate(income, expenses);
  const expenseMove = movement(expenses, props.previousTotals?.total_expenses);
  const incomeMove = movement(income, props.previousTotals?.total_income);

  return (
    <div
      className={cn(
        "grid",
        desktop ? "grid-cols-4 gap-4" : "grid-cols-2",
        !desktop && (mobile ? "gap-3" : "gap-4"),
      )}
    >
      <Kpi
        compact={mobile}
        label={t("analytics.kpi.expensesIn", { month: monthWord(t, selected, "monthsNom") })}
        value={money(expenses)}
      >
        {expenseMove ? (
          <MovementNote
            kind="expenses"
            {...expenseMove}
            month={monthWord(t, previous, "monthsLoc")}
            short={mobile}
          />
        ) : null}
      </Kpi>

      <Kpi
        compact={mobile}
        label={t("analytics.kpi.incomeIn", { month: monthWord(t, selected, "monthsNom") })}
        value={money(income)}
      >
        {incomeMove ? (
          <MovementNote
            kind="income"
            {...incomeMove}
            month={monthWord(t, previous, "monthsLoc")}
            short={mobile}
          />
        ) : null}
      </Kpi>

      {mobile ? null : (
        <>
          <Kpi
            compact={false}
            label={t("analytics.kpi.savings")}
            value={saved === null ? "—" : `${saved.replace("-", "−")}%`}
          >
            <p className="text-12 text-muted-foreground">{t("analytics.kpi.savedNote")}</p>
          </Kpi>

          <Kpi
            compact={false}
            label={t("analytics.kpi.perDay")}
            value={money(divideAmount(expenses, Math.max(1, days)))}
          >
            <p className="text-12 text-muted-foreground">
              {t("analytics.kpi.perDayNote", { count: days })}
            </p>
          </Kpi>
        </>
      )}
    </div>
  );
}
