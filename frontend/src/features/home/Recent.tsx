import { useState } from "react";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { CategoryKind, Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Chip } from "@/components/ui/chip.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { toQuery } from "@/features/transactions/filters.ts";
import { transactionsQueryOptions } from "@/features/transactions/queries.ts";
import { TransactionList } from "@/features/transactions/TransactionList.tsx";
import { CARD, LINK } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { TYPE_FILTERS } from "./Wallets.tsx";

const RECENT_LIMIT = 5;

export function Recent({ wallets, layout }: { wallets: readonly Wallet[]; layout: ShellLayout }) {
  const api = useApi();
  const router = useRouter();
  const { t } = useTranslation();
  const { currency } = useDisplayCurrency();
  const categories = useQuery(categoriesQueryOptions(api));
  const [type, setType] = useState<"" | CategoryKind>("");

  const transactions = useInfiniteQuery({
    ...transactionsQueryOptions(
      api,
      toQuery(
        { search: "", walletId: "", categoryId: "", type, flag: "", from: "", to: "" },
        "",
        currency,
      ),
    ),
    enabled: currency !== undefined,
    placeholderData: (data) => data,
  });

  const rows = transactions.data?.pages[0]?.transactions.slice(0, RECENT_LIMIT);

  const mobile = layout === "mobile";

  const title = mobile ? t("home.transactions") : t("home.recent");

  return (
    <section aria-label={title} className={cn(CARD, mobile ? "px-4 py-2" : "px-6 py-2")}>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-1">
        <h2 className="text-18 font-extrabold">{title}</h2>

        {mobile ? (
          <Link to="/transactions" className={LINK}>
            {t("home.all")}
          </Link>
        ) : (
          <div className="flex gap-2">
            {TYPE_FILTERS.map((value) => (
              <Chip
                key={value}
                variant={type === value ? "selected" : "default"}
                onClick={() => setType(value)}
              >
                {value === ""
                  ? t("transactions.filters.all")
                  : t(`transactions.filters.kinds.${value}`)}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {!rows || !categories.data ? (
        <Skeleton className="my-3 h-40 rounded-14" />
      ) : rows.length === 0 ? (
        <p className="py-4 text-14 text-muted-foreground">{t("home.noTransactions")}</p>
      ) : (
        <TransactionList
          rows={rows}
          wallets={wallets}
          categories={categories.data}
          selectedId={undefined}
          onSelect={() => void router.navigate({ to: "/transactions" })}
          compact={mobile}
        />
      )}
    </section>
  );
}
