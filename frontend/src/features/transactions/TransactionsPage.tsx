import { useCallback, useEffect, useState } from "react";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ListFilter, Plus, Search, SlidersHorizontal } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useTranslation } from "react-i18next";

import type { Transaction } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { OVERLAY_CLASS } from "@/components/ui/dialog.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { SkeletonRow } from "@/components/ui/skeleton.tsx";
import { analyticsSummaryQueryOptions } from "@/features/analytics/queries.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { useMonobankAvailable } from "@/features/monobank/use-monobank-available.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { defaultFilters, isFiltered, toQuery, type FilterValues } from "./filters.ts";
import { periodTitle } from "./PeriodFilter.tsx";
import { invalidateMoney, transactionsQueryOptions } from "./queries.ts";
import { SplitDialog } from "./SplitDialog.tsx";
import { TransactionDetail } from "./TransactionDetail.tsx";
import { useTransactionDialog } from "./TransactionDialog.tsx";
import { TransactionFilterBar } from "./TransactionFilterBar.tsx";
import { TransactionFiltersSheet } from "./TransactionFiltersSheet.tsx";
import { TransactionList } from "./TransactionList.tsx";
import { UndoDelete } from "./UndoDelete.tsx";
import { summarize, transactionTitle, walletOf } from "./view.ts";

const SEARCH_DELAY_MS = 300;

function useDebounced(value: string, delayMs: number): string {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

const negate = (amount: string) =>
  amount === "0" || amount.startsWith("-") ? amount : `-${amount}`;

function SummaryCards(props: {
  income: string | undefined;
  expenses: string | undefined;
  net: string | undefined;
  currency: string | undefined;
  compact: boolean;
}) {
  const { t, i18n } = useTranslation();

  const show = (amount: string | undefined) =>
    amount !== undefined && props.currency
      ? formatMoney(amount, props.currency, {
          locale: i18n.language,
          signDisplay: "exceptZero",
          trimWhole: true,
        })
      : "—";

  const cards = [
    { key: "income" as const, value: show(props.income), tone: "text-income" },
    { key: "expenses" as const, value: show(props.expenses), tone: "" },
    { key: "net" as const, value: show(props.net), tone: "" },
  ].slice(0, props.compact ? 2 : 3);

  return (
    <div className={cn("grid", props.compact ? "grid-cols-2 gap-3" : "grid-cols-3 gap-4")}>
      {cards.map((card) => (
        <div
          key={card.key}
          className={cn(
            "grid gap-1.5 border border-border bg-card",
            props.compact ? "rounded-18 px-4 py-3.5" : "rounded-20 px-5 py-4.5",
          )}
        >
          <span
            className={cn(
              "font-semibold text-muted-foreground",
              props.compact ? "text-12" : "text-13",
            )}
          >
            {t(`transactions.summary.${card.key}`)}
          </span>

          <span
            className={cn(
              "font-extrabold tabular-nums",
              props.compact ? "text-18" : "text-24",
              card.tone,
            )}
          >
            {card.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function Drawer(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <DialogPrimitive.Root open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={OVERLAY_CLASS} />

        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 grid w-90 max-w-full content-start gap-4.5 overflow-y-auto border-l border-border bg-card px-6 py-7 shadow-drawer outline-hidden">
          <div className="flex items-center justify-between">
            <DialogPrimitive.Title className="text-13 font-semibold text-muted-foreground">
              {t("transactions.detail.title")}
            </DialogPrimitive.Title>

            <DialogPrimitive.Close
              aria-label={t("ui.close")}
              className="flex size-8 items-center justify-center rounded-10 text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              ✕
            </DialogPrimitive.Close>
          </div>

          <DialogPrimitive.Description className="sr-only">
            {t("transactions.detail.title")}
          </DialogPrimitive.Description>

          {props.children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function TransactionsPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const layout: ShellLayout = useLayout();
  const dialog = useTransactionDialog();
  const monobank = useMonobankAvailable();

  const [defaults] = useState(() => defaultFilters(new Date()));
  const [filters, setFilters] = useState<FilterValues>(defaults);
  const search = useDebounced(filters.search, SEARCH_DELAY_MS);
  const { currency: displayCurrency } = useDisplayCurrency();
  const query = toQuery(filters, search, displayCurrency);

  const [selectedId, setSelectedId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [deleting, setDeleting] = useState<Transaction>();
  const [splittingId, setSplittingId] = useState<string>();
  const [deleted, setDeleted] = useState<Transaction>();
  const closeUndo = useCallback(() => setDeleted(undefined), [setDeleted]);

  const wallets = useQuery(walletsQueryOptions(api));
  const categories = useQuery(categoriesQueryOptions(api));

  const transactions = useInfiniteQuery({
    ...transactionsQueryOptions(api, query),
    enabled: displayCurrency !== undefined,
  });

  const rows = transactions.data?.pages.flatMap((page) => page.transactions) ?? [];

  const exactPeriod =
    displayCurrency !== undefined &&
    filters.from !== "" &&
    filters.to !== "" &&
    !filters.walletId &&
    !filters.categoryId &&
    !filters.type &&
    !filters.flag &&
    !search.trim();

  const summary = useQuery({
    ...analyticsSummaryQueryOptions(api, {
      from: filters.from,
      to: filters.to,
      display_currency: displayCurrency ?? "",
      exclude_transfers: true,
    }),
    enabled: exactPeriod,
  });

  const remove = useMutation({
    mutationFn: (transaction: Transaction) => api.deleteTransaction(transaction.id),

    onSuccess: async (_result, transaction) => {
      setDeleting(undefined);
      setDetailOpen(false);
      setDeleted(transaction);

      await invalidateMoney(queryClient);
    },
  });

  const failed = [wallets, categories].find((result) => result.isError);

  if (failed) {
    return (
      <ErrorCard
        title={t("transactions.loadError")}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void wallets.refetch();
              void categories.refetch();
            }}
          >
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(failed.error))}
      </ErrorCard>
    );
  }

  const compact = layout === "mobile";
  const walletList = wallets.data ?? [];
  const categoryList = categories.data ?? [];

  const selected =
    rows.find((row) => row.id === selectedId) ?? (layout === "desktop" ? rows[0] : undefined);

  const filtered = isFiltered(filters, defaults);

  const totals =
    exactPeriod && summary.data
      ? {
          income: summary.data.total_income,
          expenses: negate(summary.data.total_expenses),
          net: summary.data.net,
        }
      : displayCurrency
        ? summarize(rows, displayCurrency)
        : null;

  const subtitlePeriod = periodTitle(filters.from, filters.to, i18n.language);

  const select = (transaction: Transaction) => {
    setSelectedId(transaction.id);
    setDetailOpen(true);
  };

  const detail = (variant: "aside" | "drawer" | "sheet") =>
    selected ? (
      <TransactionDetail
        transaction={selected}
        wallets={walletList}
        categories={categoryList}
        variant={variant}
        onEdit={() => dialog.openEdit(selected)}
        onDelete={() => setDeleting(selected)}
        onSplit={() => setSplittingId(selected.id)}
      />
    ) : null;

  const content = (() => {
    if (transactions.isError) {
      return (
        <ErrorCard
          title={t("transactions.loadError")}
          actions={
            <Button variant="secondary" onClick={() => void transactions.refetch()}>
              {t("common.retry")}
            </Button>
          }
        >
          {t(errorMessageKey(transactions.error))}
        </ErrorCard>
      );
    }

    if (transactions.isPending || !wallets.data || !categories.data) {
      return (
        <output className="block" aria-label={t("transactions.loading")}>
          {[0, 1, 2, 3, 4].map((key) => (
            <SkeletonRow key={key} />
          ))}
        </output>
      );
    }

    if (rows.length === 0 && !filtered) {
      return (
        <EmptyState
          icon={ListFilter}
          tone="indigo"
          title={t("transactions.emptyTitle")}
          actions={
            <>
              <Button onClick={dialog.openAdd}>{t("transactions.addShort")}</Button>

              <Button variant="secondary" asChild>
                <Link to="/imports">{t("transactions.importStatement")}</Link>
              </Button>
            </>
          }
        >
          {t("transactions.emptyText")}
        </EmptyState>
      );
    }

    if (rows.length === 0) {
      return (
        <EmptyState
          icon={ListFilter}
          tone="indigo"
          title={t("transactions.nothingFound")}
          actions={
            <Button variant="secondary" onClick={() => setFilters(defaults)}>
              {t("transactions.filters.resetAll")}
            </Button>
          }
        >
          {t("transactions.noMatches")}
        </EmptyState>
      );
    }

    return (
      <div
        className={cn("max-h-list overflow-y-auto overscroll-contain", !compact && "-mx-3 px-3")}
      >
        <TransactionList
          rows={rows}
          wallets={walletList}
          categories={categoryList}
          selectedId={selected?.id}
          onSelect={select}
          compact={compact}
        />

        {transactions.hasNextPage ? (
          <div className="pt-2 pb-1">
            <Button
              variant="secondary"
              className="w-full"
              disabled={transactions.isFetchingNextPage}
              onClick={() => void transactions.fetchNextPage()}
            >
              {transactions.isFetchingNextPage ? t("common.loading") : t("common.loadMore")}
            </Button>
          </div>
        ) : null}
      </div>
    );
  })();

  const deleteDescription = deleting
    ? t(
        deleting.transfer_transaction_id
          ? "transactions.deleteTransferText"
          : "transactions.deleteText",
        {
          name: transactionTitle(deleting, t),
          amount: formatMoney(deleting.settlement_amount, deleting.settlement_currency, {
            locale: i18n.language,
            signDisplay: "exceptZero",
          }),
          date: new Date(deleting.occurred_at).toLocaleDateString(i18n.language, {
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
          wallet: walletOf(deleting, walletList)?.name ?? "",
        },
      )
    : "";

  const confirm = (
    <ConfirmDialog
      open={deleting !== undefined}
      onOpenChange={(open) => !open && setDeleting(undefined)}
      title={t("transactions.deleteTitle")}
      description={deleteDescription}
      confirmLabel={t("common.delete")}
      presentation={layout === "mobile" ? "sheet" : "dialog"}
      onConfirm={() => deleting && remove.mutate(deleting)}
    />
  );

  const undo = deleted ? (
    <UndoDelete
      key={deleted.id}
      transaction={deleted}
      mobile={layout === "mobile"}
      onClose={closeUndo}
    />
  ) : null;

  const splitDialog = (
    <SplitDialog
      transaction={rows.find((row) => row.id === splittingId)}
      categories={categoryList}
      layout={layout}
      onClose={() => setSplittingId(undefined)}
    />
  );

  const count = `${rows.length}${transactions.hasNextPage ? "+" : ""}`;

  const countLabel = t("transactions.subtitle.count", { count: rows.length, shown: count });

  const sources = t(
    monobank ? "transactions.subtitle.sources" : "transactions.subtitle.sourcesNoBank",
  );

  const subtitle = `${subtitlePeriod} · ${countLabel} · ${sources}`;

  if (layout === "mobile") {
    const setType = (type: string) => setFilters({ ...filters, type });

    return (
      <div className="-mx-5 -mt-4 grid gap-0 pb-4">
        <div className="flex items-center justify-between px-5 pt-5">
          <h1 className="text-26 font-extrabold tracking-brand">{t("transactions.title")}</h1>

          <button
            type="button"
            aria-label={t("transactions.filters.title")}
            onClick={() => setFiltersOpen(true)}
            className="flex size-11 items-center justify-center rounded-full border border-border bg-card outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <SlidersHorizontal aria-hidden className="size-5" />
          </button>
        </div>

        <div className="relative mx-4 mt-4">
          <input
            type="search"
            aria-label={t("transactions.filters.search")}
            placeholder={t("transactions.filters.searchShort")}
            maxLength={100}
            value={filters.search}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
            className="h-11.5 w-full rounded-14 border border-border bg-card pr-4 pl-10.5 text-15 outline-hidden placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-accent-from/20"
          />

          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-soft"
          />
        </div>

        <div className="mt-3.5 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {[
            ["", t("transactions.filters.all")],
            ["expense", t("transactions.filters.kinds.expense")],
            ["income", t("transactions.filters.kinds.income")],
          ].map(([value, label]) => (
            <Chip
              key={value}
              variant={filters.type === value ? "selected" : "default"}
              onClick={() => setType(value ?? "")}
            >
              {label}
            </Chip>
          ))}

          <Chip onClick={() => setFiltersOpen(true)}>{t("transactions.filters.walletChip")} ▾</Chip>

          <Chip onClick={() => setFiltersOpen(true)}>
            {t("transactions.filters.categoryChip")} ▾
          </Chip>
        </div>

        <div className="mx-4 mt-4">
          <SummaryCards
            {...(totals ?? {})}
            income={totals?.income}
            expenses={totals?.expenses}
            net={totals?.net}
            currency={displayCurrency}
            compact
          />
        </div>

        <section
          aria-label={t("transactions.listLabel")}
          className="mx-4 mt-3 rounded-22 border border-border bg-card px-4 pb-2"
        >
          {content}
        </section>

        <TransactionFiltersSheet
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          values={filters}
          defaults={defaults}
          onApply={setFilters}
          wallets={walletList}
          categories={categoryList}
          count={rows.length}
        />

        <Sheet open={detailOpen && selected !== undefined} onOpenChange={setDetailOpen}>
          <SheetContent>
            <SheetTitle className="sr-only">{t("transactions.detail.title")}</SheetTitle>

            <SheetDescription className="sr-only">
              {t("transactions.detail.title")}
            </SheetDescription>

            {detail("sheet")}
          </SheetContent>
        </Sheet>

        {confirm}
        {undo}

        {splitDialog}
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <h1 className="text-28 font-extrabold tracking-brand">{t("transactions.title")}</h1>

          <p className="text-14 text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex gap-2.5">
          <Button variant="secondary" className="h-11 px-4.5" asChild>
            <Link to="/imports">{t("transactions.importStatement")}</Link>
          </Button>

          <Button className="h-11 px-5" onClick={dialog.openAdd}>
            <Plus aria-hidden /> {t("transactions.addShort")}
          </Button>
        </div>
      </header>

      <SummaryCards
        income={totals?.income}
        expenses={totals?.expenses}
        net={totals?.net}
        currency={displayCurrency}
        compact={false}
      />

      <TransactionFilterBar
        values={filters}
        onChange={setFilters}
        wallets={walletList.filter((wallet) => !wallet.archived)}
        categories={categoryList}
        defaults={defaults}
      />

      <div className="flex flex-wrap items-start gap-5">
        <section
          aria-label={t("transactions.listLabel")}
          className="shrink grow basis-130 rounded-24 border border-border bg-card px-5 pt-1.5 pb-3"
        >
          {content}
        </section>

        {layout === "desktop" && selected ? (
          <aside
            aria-label={t("transactions.detail.title")}
            className="min-w-70 shrink grow-0 basis-85 rounded-24 border border-border bg-card p-6"
          >
            {detail("aside")}
          </aside>
        ) : null}
      </div>

      {layout === "tablet" ? (
        <Drawer open={detailOpen && selected !== undefined} onOpenChange={setDetailOpen}>
          {detail("drawer")}
        </Drawer>
      ) : null}

      {confirm}
      {undo}

      {splitDialog}
    </div>
  );
}
