import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { MultiSelectDropdown } from "@/components/ui/dropdown-panel.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { PERIODS, type PeriodKey } from "./view.ts";

export function AnalyticsHeader(props: {
  wallets: Wallet[];
  walletId: string;
  onWalletChange(id: string): void;
  period: PeriodKey;
  onPeriodChange(period: PeriodKey): void;
  currency: string;
  mobile: boolean;
}) {
  const { t, i18n } = useTranslation();

  const { walletId, period, mobile } = props;

  const locale = i18n.language;

  const currencyWords = ["UAH", "USD", "EUR"].includes(props.currency)
    ? t(`analytics.currencyIn.${props.currency as "UAH"}`)
    : t("analytics.currencyIn.other", { code: props.currency });

  const wallet = props.wallets.find((item) => item.id === walletId);

  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-4", mobile && "px-0")}>
      <div className="grid gap-1">
        <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
          {t("analytics.title")}
        </h1>

        {mobile ? null : (
          <p className="text-14 text-muted-foreground">
            {wallet
              ? t("analytics.walletSubtitle", { wallet: wallet.name, currency: currencyWords })
              : t("analytics.subtitle", { currency: currencyWords })}
          </p>
        )}
      </div>

      {mobile ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<PeriodKey>
            aria-label={t("analytics.scope")}
            value={period}
            onValueChange={props.onPeriodChange}
            options={PERIODS.map((value) => ({
              value,
              label: t(`analytics.periodNames.${value}`),
            }))}
            className="bg-card"
            itemClassName="h-auto flex-none px-4 py-2.25 text-13"
          />

          <MultiSelectDropdown
            label={wallet ? wallet.name : t("transactions.filters.allWallets")}
            allLabel={t("transactions.filters.allWallets")}
            values={walletId ? [walletId] : []}
            onValuesChange={(next) =>
              props.onWalletChange(next.find((id) => id !== walletId) ?? "")
            }
            options={props.wallets.map((item) => ({
              value: item.id,
              label: item.name,
              hint: formatMoney(item.balance, item.currency, { locale }),
            }))}
          />
        </div>
      )}
    </header>
  );
}

export function PeriodChips(props: { period: PeriodKey; onPeriodChange(period: PeriodKey): void }) {
  const { t } = useTranslation();

  return (
    <fieldset
      className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0"
      aria-label={t("analytics.scope")}
    >
      {PERIODS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={props.period === value}
          onClick={() => props.onPeriodChange(value)}
          className={cn(
            "rounded-pill px-4 py-2.25 text-13 outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
            props.period === value
              ? "bg-segment-active font-bold text-selected-foreground"
              : "border border-border font-semibold text-muted-foreground",
          )}
        >
          {t(`analytics.periodNames.${value}`)}
        </button>
      ))}
    </fieldset>
  );
}
