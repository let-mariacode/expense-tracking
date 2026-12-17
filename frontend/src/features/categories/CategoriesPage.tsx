import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { ChevronLeft, Plus, Tags } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalyticsSummary } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { analyticsSummaryQueryOptions } from "@/features/analytics/queries.ts";
import { monthRange } from "@/features/analytics/view.ts";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { todayIn } from "@/lib/dates.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { CategoryActions, CategoryAvatar, RulesList } from "./CategoryDetail.tsx";
import { CategoryDialog } from "./CategoryDialog.tsx";
import { categoriesQueryOptions, merchantRulesQueryOptions } from "./queries.ts";
import { categoryRows, type CategoryRowData } from "./view.ts";

const CARD = "rounded-24 border border-border bg-card";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

export function CategoriesPage() {
  const api = useApi();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));

  if (me.isError) {
    return (
      <ErrorCard
        title={t("categories.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void me.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(me.error))}
      </ErrorCard>
    );
  }

  if (!me.data) return <Loading />;

  return <Categories timezone={me.data.timezone} />;
}

function Loading() {
  return (
    <div aria-hidden className="grid gap-5">
      <Skeleton className="h-10 w-72 rounded-12" />

      <div className="flex flex-wrap gap-5">
        <Skeleton className="h-96 flex-[3_1_30rem] rounded-24" />

        <Skeleton className="h-96 flex-[2_1_21.25rem] rounded-24" />
      </div>
    </div>
  );
}

function Categories({ timezone }: { timezone: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const layout = useLayout();
  const mobile = layout === "mobile";
  const { currency } = useDisplayCurrency();
  const locale = i18n.language;

  const today = todayIn(timezone);
  const monthKey = today.slice(0, 7);

  const categories = useQuery(categoriesQueryOptions(api));
  const rules = useQuery(merchantRulesQueryOptions(api));

  const summary = useQuery({
    ...analyticsSummaryQueryOptions(api, {
      ...monthRange(monthKey, today),
      display_currency: currency ?? "UAH",
      exclude_transfers: true,
    }),
    enabled: currency !== null,
  });

  const rerun = useMutation({
    mutationFn: () => api.reclassifyAll(),
    onSuccess: () => invalidateMoney(queryClient),
  });

  const [selectedId, setSelectedId] = useState<string>();
  const [detailId, setDetailId] = useState<string>();
  const [adding, setAdding] = useState(false);

  if (categories.isPending) return <Loading />;

  if (categories.isError) {
    return (
      <ErrorCard
        title={t("categories.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void categories.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(categories.error))}
      </ErrorCard>
    );
  }

  const rows = categoryRows(categories.data, summary.data, rules.data ?? [], t);
  const selected = rows.find((row) => row.category.id === selectedId) ?? rows[0];
  const detail = mobile ? rows.find((row) => row.category.id === detailId) : undefined;

  const monthName = (() => {
    const key = `analytics.monthsNom.m${monthKey.slice(5, 7)}` as "analytics.monthsNom.m01";
    const name = t(key);

    return name.charAt(0).toUpperCase() + name.slice(1);
  })();

  const rulesOf = (row: CategoryRowData) =>
    (rules.data ?? []).filter((rule) => rule.category_id === row.category.id);

  const dialog = (
    <CategoryDialog
      open={adding}
      onOpenChange={setAdding}
      asSheet={mobile}
      onCreated={(created) => setSelectedId(created.id)}
    />
  );

  const addButton = mobile ? (
    <Button
      type="button"
      aria-label={t("categories.create")}
      className="size-11 rounded-pill p-0"
      onClick={() => setAdding(true)}
    >
      <Plus aria-hidden className="size-5" strokeWidth={2.5} />
    </Button>
  ) : (
    <Button type="button" className="h-11 text-14" onClick={() => setAdding(true)}>
      + {t("categories.create")}
    </Button>
  );

  if (rows.length === 0) {
    return (
      <div className="grid gap-5">
        <Header mobile={mobile} action={addButton} />

        <EmptyState icon={Tags} tone="teal" title={t("categories.empty.title")} actions={addButton}>
          {t("categories.empty.text")}
        </EmptyState>

        {dialog}
      </div>
    );
  }

  if (detail) {
    return (
      <MobileDetail
        row={detail}
        rules={rulesOf(detail)}
        rulesFailed={rules.isError}
        monthName={monthName}
        summary={summary.data}
        locale={locale}
        onBack={() => setDetailId(undefined)}
        onDeleted={() => setDetailId(undefined)}
      />
    );
  }

  const list = (
    <CategoryList
      rows={rows}
      mobile={mobile}
      monthName={monthName}
      currency={summary.data?.display_currency ?? currency ?? "UAH"}
      locale={locale}
      selectedId={selected?.category.id}
      onSelect={(id) => (mobile ? setDetailId(id) : setSelectedId(id))}
    />
  );

  if (mobile) {
    return (
      <div className="grid gap-4">
        <Header mobile action={addButton} />

        {list}

        {dialog}
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <Header mobile={false} action={addButton} />

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[3_1_30rem]">{list}</div>

        <div className="grid min-w-0 flex-[2_1_21.25rem] gap-5">
          {selected ? (
            <section className={cn(CARD, "grid gap-3.5 p-6")}>
              <div className="flex items-center gap-3">
                <CategoryAvatar row={selected} className="size-11 text-14" />

                <div className="grid min-w-0 gap-0.5">
                  <h2 className="truncate text-18 font-extrabold">{selected.name}</h2>

                  <p className="text-13 text-muted-foreground">
                    {t("categories.detail.rulesTitle")}
                  </p>
                </div>
              </div>

              <RulesList
                categoryId={selected.category.id}
                rules={rulesOf(selected)}
                mobile={false}
                failed={rules.isError}
              />

              <CategoryActions
                key={selected.category.id}
                row={selected}
                mobile={false}
                onDeleted={() => setSelectedId(undefined)}
              />
            </section>
          ) : null}

          <Guide
            rerunning={rerun.isPending}
            updated={rerun.data?.updated_count}
            failed={rerun.error}
            onRerun={() => rerun.mutate()}
          />

          <Example mobile={false} />
        </div>
      </div>

      {dialog}
    </div>
  );
}

function Header(props: { mobile: boolean; action: React.ReactNode }) {
  const { t } = useTranslation();

  if (props.mobile) {
    return (
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-26 font-extrabold tracking-brand">{t("categories.title")}</h1>

        {props.action}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="grid gap-1">
        <h1 className="text-28 font-extrabold tracking-brand">{t("categories.title")}</h1>

        <p className="text-14 text-muted-foreground">{t("categories.subtitle")}</p>
      </div>

      {props.action}
    </div>
  );
}

function sublabel(row: CategoryRowData, mobile: boolean, t: TFunction) {
  const transactions = t("categories.transactions", { count: row.count });

  if (!mobile) {
    return `${t(row.category.is_system ? "categories.origin.system" : "categories.origin.own")} · ${transactions}`;
  }

  const rules =
    row.rules > 0 ? t("categories.rulesCount", { count: row.rules }) : t("categories.withoutRules");

  return [row.category.is_system ? null : t("categories.origin.own"), transactions, rules]
    .filter(Boolean)
    .join(" · ");
}

function CategoryList(props: {
  rows: CategoryRowData[];
  mobile: boolean;
  monthName: string;
  currency: string;
  locale: string;
  selectedId: string | undefined;
  onSelect(id: string): void;
}) {
  const { t } = useTranslation();

  const amount = (row: CategoryRowData) =>
    row.total === null
      ? "—"
      : formatMoney(row.total, props.currency, {
          locale: props.locale,
          signDisplay: row.category.kind === "income" ? "always" : "auto",
        });

  if (props.mobile) {
    return (
      <ul
        aria-label={t("categories.listLabel")}
        className="rounded-22 border border-border bg-card px-4 pb-2"
      >
        {props.rows.map((row) => (
          <li key={row.category.id} className="border-t border-sidebar-border first:border-t-0">
            <button
              type="button"
              onClick={() => props.onSelect(row.category.id)}
              className={cn("flex w-full items-center gap-3 py-3 text-left", FOCUS)}
            >
              <CategoryAvatar row={row} className="size-10 text-13" />

              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-14 font-bold">{row.name}</span>

                <span className="text-12 text-muted-foreground">{sublabel(row, true, t)}</span>
              </span>

              <span className="shrink-0 text-14 font-bold tabular-nums">{amount(row)}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label={t("categories.listLabel")} className={cn(CARD, "px-5 pt-2 pb-3")}>
      <div className="flex gap-3.5 pt-3.5 pb-2 text-12 font-bold tracking-wide text-muted-soft uppercase">
        <span className="flex-1">{t("categories.colCategory")}</span>

        <span className="w-17.5 text-right">{t("categories.colRules")}</span>

        <span className="w-27.5 text-right">{props.monthName}</span>
      </div>

      <ul>
        {props.rows.map((row) => (
          <li key={row.category.id} className="-mx-3">
            <button
              type="button"
              aria-pressed={row.category.id === props.selectedId}
              onClick={() => props.onSelect(row.category.id)}
              className={cn(
                "flex w-full items-center gap-3.5 rounded-14 border-t border-sidebar-border p-3 text-left text-foreground hover:bg-row-hover aria-pressed:bg-row-selected",
                FOCUS,
              )}
            >
              <CategoryAvatar row={row} className="size-10 text-13" />

              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-15 font-bold">{row.name}</span>

                <span className="text-12 text-muted-foreground">{sublabel(row, false, t)}</span>
              </span>

              <span className="w-17.5 text-right text-14 font-semibold text-chip-foreground tabular-nums">
                {row.rules}
              </span>

              <span className="w-27.5 text-right text-15 font-bold tabular-nums">
                {amount(row)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const GUIDE = ["manual", "rule", "mcc", "cache", "model"] as const;

function Guide(props: {
  rerunning: boolean;
  updated: number | undefined;
  failed: unknown;
  onRerun(): void;
}) {
  const { t } = useTranslation();

  return (
    <section className={cn(CARD, "grid gap-3 p-6")}>
      <h2 className="text-16 font-extrabold">{t("categories.guide.title")}</h2>

      <ol className="grid gap-3">
        {GUIDE.map((step, index) => (
          <li key={step} className="flex gap-3">
            <span
              aria-hidden
              className="flex size-6 shrink-0 items-center justify-center rounded-pill bg-sidebar-border text-12 font-extrabold"
            >
              {index + 1}
            </span>

            <span className="grid gap-0.5">
              <span className="text-14 font-bold">{t(`categories.guide.${step}.title`)}</span>

              <span className="text-12 text-muted-foreground">
                {t(`categories.guide.${step}.text`)}
              </span>
            </span>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={props.rerunning}
          onClick={props.onRerun}
        >
          {t("categories.rules.rerun")}
        </Button>

        {props.updated === undefined ? null : (
          <output className="text-13 text-muted-foreground">
            {t("categories.rules.updated", { total: props.updated })}
          </output>
        )}
      </div>

      {props.failed ? <ErrorNotice message={errorMessageKey(props.failed)} /> : null}
    </section>
  );
}

/** A static example of the question asked after a category change; the real one is in the transaction dialog. */
function Example({ mobile }: { mobile: boolean }) {
  const { t } = useTranslation();

  return (
    <section
      className={cn(
        "grid gap-3.5 rounded-20 border border-border-strong bg-gradient-wallet",
        mobile ? "p-4.5" : "p-5",
      )}
    >
      <p className="text-11 font-bold tracking-wider text-muted-soft uppercase">
        {t("categories.example.label")}
      </p>

      <p className="text-15 leading-snug font-bold">{t("categories.example.question")}</p>

      <div inert className="flex gap-2.5">
        <Button type="button" className={cn("flex-1", mobile ? "h-11.5" : "h-11")}>
          {t("categories.example.always")}
        </Button>

        <Button
          type="button"
          variant="secondary"
          className={cn("flex-1", mobile ? "h-11.5" : "h-11")}
        >
          {t(mobile ? "categories.example.onceShort" : "categories.example.once")}
        </Button>
      </div>
    </section>
  );
}

function MobileDetail(props: {
  row: CategoryRowData;
  rules: React.ComponentProps<typeof RulesList>["rules"];
  rulesFailed: boolean;
  monthName: string;
  summary: AnalyticsSummary | undefined;
  locale: string;
  onBack(): void;
  onDeleted(): void;
}) {
  const { t } = useTranslation();
  const { row } = props;
  const currency = props.summary?.display_currency ?? "UAH";

  const note =
    row.percentage === null
      ? t("categories.transactions", { count: row.count })
      : t(row.category.kind === "income" ? "categories.incomeShare" : "categories.spendShare", {
          count: t("categories.transactions", { count: row.count }),
          percent: row.percentage,
        });

  return (
    <div className="grid gap-3.5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={t("categories.back")}
          onClick={props.onBack}
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-pill border border-border bg-card",
            FOCUS,
          )}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>

        <h1 className="min-w-0 truncate text-24 font-extrabold tracking-brand">{row.name}</h1>
      </div>

      <section className="grid gap-1 rounded-22 border border-border bg-gradient-promo p-4.5">
        <p className="text-13 font-semibold text-muted-foreground">{props.monthName}</p>

        <p className="text-32 font-extrabold tracking-brand tabular-nums">
          {formatMoney(row.total ?? "0", currency, { locale: props.locale })}
        </p>

        <p className="text-12 text-muted-foreground">{note}</p>
      </section>

      <section className="grid gap-2.5 rounded-22 border border-border bg-card p-4.5">
        <h2 className="text-16 font-extrabold">{t("categories.detail.rulesTitle")}</h2>

        <RulesList
          categoryId={row.category.id}
          rules={props.rules}
          mobile
          failed={props.rulesFailed}
        />

        <CategoryActions row={row} mobile onDeleted={props.onDeleted} />
      </section>

      <Example mobile />
    </div>
  );
}
