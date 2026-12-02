import { useTranslation } from "react-i18next";
import type { HistoricalConversion, LiveConversion } from "@/api/schemas.ts";
import { formatMoney } from "@/lib/money.ts";

/**
 * An amount converted to the display currency: "≈ $109.09" with the rate as a
 * tooltip, or a clear "rate unavailable" marker. A rate is never guessed: the
 * marker says why there is none. Nothing is shown when the original already is
 * in the display currency.
 *
 * `live` is for "worth now" values (wallet balances): the text then also says
 * when the rate was fetched, and warns when only the last known rate was left.
 */
export function ConvertedAmount(props: {
  conversion: HistoricalConversion | LiveConversion;
  originalCurrency: string;
  live?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { conversion } = props;

  if (conversion.currency === props.originalCurrency) return null;

  if (conversion.status === "rate_unavailable") {
    return (
      <p
        className="text-xs text-amber-700 dark:text-amber-400"
        title={t(`conversion.reasons.${conversion.reason}`)}
      >
        {t("conversion.unavailable", { currency: conversion.currency })}
      </p>
    );
  }

  const when = "as_of" in conversion && conversion.as_of ? conversion.as_of : null;

  const formatted = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" });

  const hint =
    "rate_date" in conversion
      ? conversion.rate_date
        ? t("conversion.nbuRate", { date: conversion.rate_date, rate: conversion.rate })
        : undefined
      : t("conversion.liveRate", {
          rate: conversion.rate,
          providers: conversion.providers.join(", "),
          time: when ? formatted(when) : "—",
        });

  const stale = "stale" in conversion && conversion.stale;

  return (
    <>
      <p className="text-xs text-muted-foreground tabular-nums" title={hint}>
        ≈{" "}
        {formatMoney(conversion.amount, conversion.currency, {
          locale: i18n.language,
          signDisplay: "exceptZero",
        })}
        {props.live && when ? ` · ${t("conversion.asOf", { time: formatted(when) })}` : null}
      </p>

      {stale ? (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t("conversion.stale", { time: when ? formatted(when) : "—" })}
        </p>
      ) : null}
    </>
  );
}
