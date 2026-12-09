import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Wallet as WalletIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { TransactionAmount } from "@/features/transactions/TransactionList.tsx";
import { transactionsQueryOptions } from "@/features/transactions/queries.ts";
import {
  avatarStyle,
  categoryOf,
  initials,
  transactionTitle,
} from "@/features/transactions/view.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { AddWalletTile, WalletCard, WalletRow } from "./WalletCards.tsx";
import { WalletDialog } from "./WalletDialog.tsx";
import { WalletForm } from "./WalletForm.tsx";
import { walletsQueryOptions } from "./queries.ts";
import { totalIn, totalsByCurrency } from "./view.ts";

const PANEL_NAME_ID = "new-wallet-panel-name";

const SECTION = "rounded-24 border border-border bg-card";

/** The last three operations of the selected wallet. */
function Operations(props: { wallet: Wallet; onEdit(): void }) {
  const api = useApi();
  const { t } = useTranslation();
  const { currency: displayCurrency } = useDisplayCurrency();
  const categories = useQuery(categoriesQueryOptions(api));

  const transactions = useInfiniteQuery({
    ...transactionsQueryOptions(api, {
      wallet_id: props.wallet.id,
      ...(displayCurrency ? { display_currency: displayCurrency } : {}),
    }),
    enabled: displayCurrency !== undefined,
  });

  const rows = transactions.data?.pages[0]?.transactions.slice(0, 3) ?? [];

  return (
    <section
      aria-label={t("wallets.operations", { name: props.wallet.name })}
      className={cn(SECTION, "min-w-0 flex-[1_1_27.5rem] px-6 pt-2 pb-4")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-2">
        <h2 className="text-18 font-extrabold">
          {t("wallets.operations", { name: props.wallet.name })}
        </h2>

        <div className="flex items-center gap-3">
          <span className="text-13 text-muted-foreground">
            {props.wallet.source === "monobank"
              ? t("wallets.sync.monobank")
              : t("wallets.sync.manual")}
          </span>

          <Button type="button" variant="secondary" size="sm" onClick={props.onEdit}>
            {t("wallets.edit")}
          </Button>
        </div>
      </div>

      {transactions.isPending ? (
        <div aria-hidden className="grid gap-3 py-3">
          <Skeleton className="h-10 rounded-13" />

          <Skeleton className="h-10 rounded-13" />

          <Skeleton className="h-10 rounded-13" />
        </div>
      ) : transactions.isError ? (
        <p role="alert" className="py-3 text-14 text-danger-foreground">
          {t(errorMessageKey(transactions.error))}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-3 text-14 text-muted-foreground">{t("wallets.noOperations")}</p>
      ) : (
        <ul>
          {rows.map((transaction) => {
            const title = transactionTitle(transaction, t);

            return (
              <li
                key={transaction.id}
                className="flex items-center gap-3.5 border-t border-sidebar-border py-3 first:border-t-0"
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-13 text-15 font-extrabold",
                    avatarStyle(title),
                  )}
                >
                  {initials(title)}
                </span>

                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate text-15 font-bold">{title}</span>

                  <span className="truncate text-13 text-muted-foreground">
                    {categoryOf(transaction, categories.data ?? [], t)}
                  </span>
                </span>

                <TransactionAmount transaction={transaction} className="text-15" />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The desktop panel for a new wallet. */
function NewWalletPanel({ onCreated }: { onCreated?: (wallet: Wallet) => void }) {
  const { t } = useTranslation();
  const [version, setVersion] = useState(0);

  return (
    <section
      aria-label={t("wallets.newWallet")}
      className={cn(SECTION, "grid min-w-70 flex-[0_1_23.75rem] content-start gap-4 p-6")}
    >
      <h2 className="text-18 font-extrabold">{t("wallets.newWallet")}</h2>

      <WalletForm
        // "Cancel" resets the form: a new key is a new, empty form.
        key={version}
        variant="panel"
        {...(onCreated ? { onCreated } : {})}
        onDone={() => setVersion((current) => current + 1)}
      />
    </section>
  );
}

function CurrencyTotals({ wallets }: { wallets: readonly Wallet[] }) {
  const { t, i18n } = useTranslation();

  return (
    <div className="flex flex-wrap gap-3">
      {totalsByCurrency(wallets).map(([currency, amount]) => (
        <div
          key={currency}
          className="grid flex-[1_1_12.5rem] gap-1 rounded-20 border border-border bg-card px-5 py-4"
        >
          <span className="text-13 font-semibold text-muted-foreground">
            {["UAH", "USD", "EUR"].includes(currency)
              ? t(`wallets.totals.${currency as "UAH"}`)
              : t("wallets.totals.other", { code: currency })}
          </span>

          <span className="text-22 font-extrabold tabular-nums">
            {formatMoney(amount, currency, { locale: i18n.language })}
          </span>
        </div>
      ))}
    </div>
  );
}

function Loading({ layout }: { layout: ShellLayout }) {
  return (
    <div aria-hidden className="grid gap-4">
      <Skeleton className="h-10 w-60 rounded-12" />

      <div
        className={cn(
          "grid gap-4",
          layout === "desktop"
            ? "grid-cols-3"
            : layout === "tablet"
              ? "grid-cols-2"
              : "grid-cols-1",
        )}
      >
        {Array.from({ length: layout === "mobile" ? 3 : 3 }, (_, index) => (
          <Skeleton
            key={index}
            className={layout === "mobile" ? "h-22 rounded-20" : "h-50 rounded-22"}
          />
        ))}
      </div>
    </div>
  );
}

export function WalletsPage() {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const layout: ShellLayout = useLayout();
  const { currency: displayCurrency } = useDisplayCurrency();

  const wallets = useQuery({
    ...walletsQueryOptions(api, displayCurrency),
    enabled: displayCurrency !== undefined,
  });

  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [dialog, setDialog] = useState<{ wallet?: Wallet } | undefined>();

  if (wallets.isPending) return <Loading layout={layout} />;

  if (wallets.isError) {
    return (
      <ErrorCard
        title={t("wallets.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void wallets.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(wallets.error))}
      </ErrorCard>
    );
  }

  const mobile = layout === "mobile";
  const desktop = layout === "desktop";
  const visible = wallets.data.filter((wallet) => showArchived || !wallet.archived);
  const active = wallets.data.filter((wallet) => !wallet.archived);
  const selected = visible.find((wallet) => wallet.id === selectedId) ?? visible[0];

  const openNew = () => {
    if (desktop) {
      document.getElementById(PANEL_NAME_ID)?.focus();
    } else {
      setDialog({});
    }
  };

  const newWalletButton = (
    <Button type="button" className="h-11 text-14" onClick={openNew}>
      + {t("wallets.newWallet")}
    </Button>
  );

  if (wallets.data.length === 0) {
    return (
      <div className="grid gap-6">
        <h1 className="text-28 font-extrabold tracking-brand">{t("wallets.title")}</h1>

        <EmptyState
          icon={WalletIcon}
          tone="teal"
          title={t("wallets.emptyTitle")}
          actions={
            <>
              {newWalletButton}

              <Button asChild variant="secondary" size="lg">
                <Link to="/monobank">{t("wallets.connectMonobank")}</Link>
              </Button>
            </>
          }
        >
          {t("wallets.emptyText")}
        </EmptyState>

        {desktop ? <NewWalletPanel /> : null}

        <WalletDialog
          open={dialog !== undefined}
          onOpenChange={(open) => !open && setDialog(undefined)}
          wallet={dialog?.wallet}
          asSheet={mobile}
        />
      </div>
    );
  }

  const total = displayCurrency ? totalIn(active, displayCurrency) : null;
  const money = (amount: string) =>
    displayCurrency ? formatMoney(amount, displayCurrency, { locale: i18n.language }) : "—";

  const currencyCount = new Set(active.map((wallet) => wallet.currency)).size;

  const archivedToggle = wallets.data.some((wallet) => wallet.archived) ? (
    <label className="flex items-center gap-2 text-13 text-muted-foreground">
      <input
        type="checkbox"
        checked={showArchived}
        onChange={(event) => setShowArchived(event.target.checked)}
      />

      {t("wallets.showArchived")}
    </label>
  ) : null;

  const dialogs = (
    <WalletDialog
      open={dialog !== undefined}
      onOpenChange={(open) => !open && setDialog(undefined)}
      wallet={dialog?.wallet}
      asSheet={mobile}
      onCreated={(wallet) => setSelectedId(wallet.id)}
    />
  );

  if (mobile) {
    return (
      <div className="-mx-1 grid gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-26 font-extrabold tracking-brand">{t("wallets.title")}</h1>

          <button
            type="button"
            aria-label={t("wallets.newWallet")}
            onClick={openNew}
            className="flex size-11 items-center justify-center rounded-full bg-gradient-accent text-on-gradient outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Plus aria-hidden className="size-5.5" strokeWidth={2.5} />
          </button>
        </div>

        <section className="grid gap-1.5 rounded-22 border border-border bg-gradient-promo p-5">
          <span className="text-13 font-semibold text-muted-foreground">
            {t("wallets.mobileTotal")} · {t("wallets.subtitle.wallets", { count: active.length })}
          </span>

          <span className="text-34 font-extrabold tracking-display tabular-nums">
            {total === null ? "—" : money(total)}
          </span>
        </section>

        {archivedToggle}

        <ul className="grid gap-3">
          {visible.map((wallet) => (
            <li key={wallet.id}>
              <WalletRow wallet={wallet} onOpen={() => setDialog({ wallet })} />
            </li>
          ))}
        </ul>

        <AddWalletTile compact onClick={openNew} />

        {dialogs}
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-28 font-extrabold tracking-brand">{t("wallets.title")}</h1>

          <p className="text-14 text-muted-foreground">
            {t("wallets.subtitle.wallets", { count: active.length })} {t("wallets.subtitle.in")}{" "}
            {t("wallets.subtitle.currencies", { count: currencyCount })} ·{" "}
            {t("wallets.subtitle.total")} {total === null ? "—" : money(total)}
          </p>
        </div>

        {newWalletButton}
      </header>

      <CurrencyTotals wallets={active} />

      {archivedToggle}

      <ul className={cn("grid gap-4", desktop ? "grid-cols-3" : "grid-cols-2")}>
        {visible.map((wallet) => (
          <li key={wallet.id} className="flex">
            <WalletCard
              wallet={wallet}
              selected={wallet.id === selected?.id}
              onSelect={() => setSelectedId(wallet.id)}
            />
          </li>
        ))}

        <li className="flex">
          <AddWalletTile onClick={openNew} />
        </li>
      </ul>

      <div className="flex flex-wrap items-start gap-5">
        {selected ? (
          <Operations wallet={selected} onEdit={() => setDialog({ wallet: selected })} />
        ) : null}

        {desktop ? <NewWalletPanel onCreated={(wallet) => setSelectedId(wallet.id)} /> : null}
      </div>

      {dialogs}
    </div>
  );
}
