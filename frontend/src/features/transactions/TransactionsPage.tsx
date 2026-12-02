import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { categoryKindSchema, type TransactionFilters } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { startOfDay } from "@/lib/dates.ts";
import { transactionsQueryOptions } from "./queries.ts";
import {
  NO_FILTERS,
  TransactionFiltersForm,
  type FilterValues,
} from "./TransactionFiltersForm.tsx";
import { TransactionForm } from "./TransactionForm.tsx";
import { TransactionRow } from "./TransactionRow.tsx";

const SEARCH_DELAY_MS = 300;

/** The value, once it has stopped changing. */
function useDebounced(value: string, delayMs: number): string {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

function toQuery(
  values: FilterValues,
  search: string,
  displayCurrency: string | undefined,
): TransactionFilters {
  const type = categoryKindSchema.safeParse(values.type);
  const from = values.from ? startOfDay(values.from) : undefined;
  // The API's "to" is exclusive; the chosen day is included.
  const to = values.to ? startOfDay(values.to, 1) : undefined;

  return {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(values.walletId ? { wallet_id: values.walletId } : {}),
    ...(values.categoryId ? { category_id: values.categoryId } : {}),
    ...(type.success ? { type: type.data } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(displayCurrency ? { display_currency: displayCurrency } : {}),
  };
}

export function TransactionsPage() {
  const api = useApi();
  const { t } = useTranslation();

  const [filters, setFilters] = useState(NO_FILTERS);
  const search = useDebounced(filters.search, SEARCH_DELAY_MS);
  const { currency: displayCurrency } = useDisplayCurrency();
  const query = toQuery(filters, search, displayCurrency);

  const wallets = useQuery(walletsQueryOptions(api));
  const categories = useQuery(categoriesQueryOptions(api));
  const transactions = useInfiniteQuery({
    ...transactionsQueryOptions(api, query),
    // The display currency (from the profile) is part of the request: wait for it.
    enabled: displayCurrency !== undefined,
  });

  const failed = [wallets, categories].find((result) => result.isError);

  if (failed) {
    return (
      <ErrorNotice
        message="transactions.loadError"
        detail={errorMessageKey(failed.error)}
        onRetry={() => {
          void wallets.refetch();
          void categories.refetch();
        }}
      />
    );
  }

  if (!wallets.data || !categories.data) {
    return (
      <output className="block text-sm text-muted-foreground">{t("transactions.loading")}</output>
    );
  }

  const active = wallets.data.filter((wallet) => !wallet.archived);
  const rows = transactions.data?.pages.flatMap((page) => page.transactions) ?? [];
  const filtered = Object.keys(query).length > 0;

  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{t("transactions.title")}</h1>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("transactions.add")}</h2>
          </CardTitle>
        </CardHeader>

        <CardContent>
          {active.length === 0 ? (
            <p>
              {t("transactions.needWallet")}{" "}
              <Link to="/wallets" className="underline underline-offset-4">
                {t("transactions.goToWallets")}
              </Link>
            </p>
          ) : (
            <TransactionForm wallets={active} categories={categories.data} />
          )}
        </CardContent>
      </Card>

      <TransactionFiltersForm
        values={filters}
        onChange={setFilters}
        wallets={wallets.data}
        categories={categories.data}
      />

      <Card>
        <CardContent>
          {transactions.isPending ? (
            <output className="block text-muted-foreground">{t("transactions.loading")}</output>
          ) : null}

          {transactions.isError ? (
            <ErrorNotice
              message="transactions.loadError"
              detail={errorMessageKey(transactions.error)}
              onRetry={() => void transactions.refetch()}
            />
          ) : null}

          {transactions.isSuccess && rows.length === 0 ? (
            <p className="text-muted-foreground">
              {t(filtered ? "transactions.noMatches" : "transactions.empty")}
            </p>
          ) : null}

          <ul className="divide-y">
            {rows.map((transaction) => (
              <TransactionRow
                key={transaction.id}
                transaction={transaction}
                wallets={wallets.data}
                categories={categories.data}
              />
            ))}
          </ul>

          {transactions.hasNextPage ? (
            <Button
              variant="outline"
              disabled={transactions.isFetchingNextPage}
              onClick={() => void transactions.fetchNextPage()}
            >
              {transactions.isFetchingNextPage ? t("common.loading") : t("common.loadMore")}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
