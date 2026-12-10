import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { categoryKindSchema, type Category, type Wallet } from "@/api/schemas.ts";
import { Chip } from "@/components/ui/chip.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { MultiSelectDropdown } from "@/components/ui/dropdown-panel.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { formatMoney } from "@/lib/money.ts";
import { type FilterValues } from "./filters.ts";
import { PeriodFilter } from "./PeriodFilter.tsx";

/** The API takes one wallet and one category, so these behave as single choices. */
function single(next: string[], current: string): string {
  return next.find((value) => value !== current) ?? "";
}

export function TransactionFilterBar(props: {
  values: FilterValues;
  onChange(values: FilterValues): void;
  wallets: readonly Wallet[];
  categories: readonly Category[];
  defaults: FilterValues;
}) {
  const { t, i18n } = useTranslation();
  const { values } = props;
  const set = (change: Partial<FilterValues>) => props.onChange({ ...values, ...change });

  const wallet = props.wallets.find((item) => item.id === values.walletId);
  const category = props.categories.find((item) => item.id === values.categoryId);

  return (
    <search
      aria-label={t("transactions.filters.title")}
      className="flex flex-wrap items-center gap-3"
    >
      <div className="relative shrink grow basis-60">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-soft"
        />

        <input
          type="search"
          aria-label={t("transactions.filters.search")}
          placeholder={t("transactions.filters.searchPlaceholder")}
          maxLength={100}
          value={values.search}
          onChange={(event) => set({ search: event.target.value })}
          className="h-11 w-full rounded-12 border border-border bg-card pr-4 pl-10.5 text-14 text-foreground transition-colors outline-hidden placeholder:text-muted-foreground hover:border-border-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-accent-from/20"
        />
      </div>

      <Segmented
        aria-label={t("transactions.filters.type")}
        value={values.type || "all"}
        onValueChange={(next) => set({ type: next === "all" ? "" : next })}
        className="bg-card"
        itemClassName="h-9 flex-none rounded-9 px-4 text-13"
        options={[
          { value: "all", label: t("transactions.filters.all") },
          ...categoryKindSchema.options.toReversed().map((kind) => ({
            value: kind,
            label: t(`transactions.filters.kinds.${kind}`),
          })),
        ]}
      />

      <MultiSelectDropdown
        label={wallet ? wallet.name : t("transactions.filters.allWallets")}
        allLabel={t("transactions.filters.allWallets")}
        values={values.walletId ? [values.walletId] : []}
        onValuesChange={(next) => set({ walletId: single(next, values.walletId) })}
        options={props.wallets.map((item) => ({
          value: item.id,
          label: item.name,
          hint: formatMoney(item.balance, item.currency, { locale: i18n.language }),
        }))}
      />

      <MultiSelectDropdown
        label={
          values.categoryId === "none"
            ? t("categories.none")
            : category
              ? categoryName(category, t)
              : t("transactions.filters.categories")
        }
        allLabel={t("transactions.filters.allCategories")}
        values={values.categoryId ? [values.categoryId] : []}
        onValuesChange={(next) => set({ categoryId: single(next, values.categoryId) })}
        options={[
          { value: "none", label: t("categories.none") },
          ...props.categories.map((item) => ({ value: item.id, label: categoryName(item, t) })),
        ]}
      />

      <Chip
        variant={values.flag === "flagged" ? "selected" : "default"}
        aria-pressed={values.flag === "flagged"}
        onClick={() => set({ flag: values.flag === "flagged" ? "" : "flagged" })}
      >
        {t("transactions.filters.flagged")}
      </Chip>

      <div className="ml-10">
        <PeriodFilter
          from={values.from}
          to={values.to}
          defaults={props.defaults}
          onChange={(range) => set(range)}
        />
      </div>
    </search>
  );
}
