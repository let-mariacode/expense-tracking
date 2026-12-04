import { useTranslation } from "react-i18next";
import type { Category, CategoryTotal } from "@/api/schemas.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { formatMoney } from "@/lib/money.ts";

/** Categories with their share of the total, largest first: a bar, the percentage and the amount. */
export function CategoryBreakdown(props: {
  totals: readonly CategoryTotal[];
  categories: readonly Category[];
  currency: string;
  tone: "expense" | "income";
}) {
  const { t, i18n } = useTranslation();

  const nameOf = (id: string | null) => {
    if (id === null) return t("analytics.uncategorized");

    const category = props.categories.find((candidate) => candidate.id === id);

    return category ? categoryName(category, t) : t("analytics.unknownCategory");
  };

  return (
    <ul className="grid gap-3">
      {props.totals.map((entry) => (
        <li key={entry.category_id ?? "none"} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 break-words">{nameOf(entry.category_id)}</span>

            <span className="shrink-0 tabular-nums">
              {formatMoney(entry.total, props.currency, { locale: i18n.language })}
              <span className="ml-2 text-xs text-muted-foreground">
                {t("analytics.percent", { value: entry.percentage })}
              </span>
            </span>
          </div>

          <div aria-hidden className="h-2 rounded-full bg-muted">
            <div
              className={`h-full rounded-full ${props.tone === "expense" ? "bg-rose-600" : "bg-emerald-600"}`}
              style={{ width: `${Math.min(100, Number(entry.percentage))}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
