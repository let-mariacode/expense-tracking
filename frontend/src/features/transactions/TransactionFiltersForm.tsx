import { useTranslation } from "react-i18next";
import { categoryKindSchema, type Category, type Wallet } from "@/api/schemas.ts";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { CategoryOptions } from "@/features/categories/CategoryOptions.tsx";

/** Raw values of the filter controls; empty string means "not filtered". */
export interface FilterValues {
  search: string;
  walletId: string;
  categoryId: string;
  type: string;
  /** Local days, "YYYY-MM-DD", both inclusive. */
  from: string;
  to: string;
}

export const NO_FILTERS: FilterValues = {
  search: "",
  walletId: "",
  categoryId: "",
  type: "",
  from: "",
  to: "",
};

export function TransactionFiltersForm({
  values,
  onChange,
  wallets,
  categories,
}: {
  values: FilterValues;
  onChange(values: FilterValues): void;
  wallets: readonly Wallet[];
  categories: readonly Category[];
}) {
  const { t } = useTranslation();
  const set = (change: Partial<FilterValues>) => onChange({ ...values, ...change });

  return (
    <search aria-label={t("transactions.filters.title")} className="grid gap-3 sm:grid-cols-3">
      <Field id="filter-search" label={t("transactions.filters.search")}>
        <Input
          id="filter-search"
          type="search"
          maxLength={100}
          value={values.search}
          onChange={(event) => set({ search: event.target.value })}
        />
      </Field>

      <Field id="filter-wallet" label={t("transactions.filters.wallet")}>
        <NativeSelect
          id="filter-wallet"
          className="w-full"
          value={values.walletId}
          onChange={(event) => set({ walletId: event.target.value })}
        >
          <NativeSelectOption value="">{t("transactions.filters.allWallets")}</NativeSelectOption>
          {wallets.map((wallet) => (
            <NativeSelectOption key={wallet.id} value={wallet.id}>
              {wallet.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <Field id="filter-category" label={t("transactions.filters.category")}>
        <NativeSelect
          id="filter-category"
          className="w-full"
          value={values.categoryId}
          onChange={(event) => set({ categoryId: event.target.value })}
        >
          <NativeSelectOption value="">
            {t("transactions.filters.allCategories")}
          </NativeSelectOption>
          <NativeSelectOption value="none">{t("categories.none")}</NativeSelectOption>
          <CategoryOptions categories={categories} />
        </NativeSelect>
      </Field>

      <Field id="filter-type" label={t("transactions.filters.type")}>
        <NativeSelect
          id="filter-type"
          className="w-full"
          value={values.type}
          onChange={(event) => set({ type: event.target.value })}
        >
          <NativeSelectOption value="">{t("transactions.filters.allTypes")}</NativeSelectOption>
          {categoryKindSchema.options.toReversed().map((option) => (
            <NativeSelectOption key={option} value={option}>
              {t(`categories.kinds.${option}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <Field id="filter-from" label={t("transactions.filters.from")}>
        <Input
          id="filter-from"
          type="date"
          value={values.from}
          onChange={(event) => set({ from: event.target.value })}
        />
      </Field>

      <Field id="filter-to" label={t("transactions.filters.to")}>
        <Input
          id="filter-to"
          type="date"
          value={values.to}
          onChange={(event) => set({ to: event.target.value })}
        />
      </Field>

      <div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(NO_FILTERS)}>
          {t("transactions.filters.clear")}
        </Button>
      </div>
    </search>
  );
}
