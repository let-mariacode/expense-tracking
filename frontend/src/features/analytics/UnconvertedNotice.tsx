import { useTranslation } from "react-i18next";

import type { AnalyticsSummary } from "@/api/schemas.ts";

export function UnconvertedNotice({
  unconverted,
}: {
  unconverted: AnalyticsSummary["unconverted"];
}) {
  const { t } = useTranslation();

  if (unconverted.count === 0) return null;

  return (
    <output className="block rounded-14 border border-amber-300 bg-amber-50 p-3 text-14 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
      <p className="font-medium">
        {t("analytics.unconverted.title", { count: unconverted.count })}
      </p>

      <p>{t("analytics.unconverted.explanation")}</p>

      <ul className="mt-1 list-disc pl-5">
        {unconverted.by_currency.map((entry) => (
          <li key={entry.currency}>
            {t("analytics.unconverted.line", { currency: entry.currency, count: entry.count })}
            {" — "}
            {t(`conversion.reasons.${entry.reason}`)}
          </li>
        ))}
      </ul>
    </output>
  );
}
