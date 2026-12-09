import { useTranslation } from "react-i18next";
import type { Category, Transaction, Wallet } from "@/api/schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { TransactionAmount } from "./TransactionList.tsx";
import { avatarStyle, initials, transactionNote, transactionTitle, walletOf } from "./view.ts";

function Row(props: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 bg-sidebar px-4 py-3.25 text-14">
      <dt className="text-muted-foreground">{props.label}</dt>

      <dd className="text-right font-bold">{props.value}</dd>
    </div>
  );
}

/**
 * Everything about one transaction, in the three places it appears: the
 * desktop aside (with a note field), the tablet drawer and the mobile sheet
 * (with a note row and, for automatic categories, the rule box).
 */
export function TransactionDetail(props: {
  transaction: Transaction;
  wallets: readonly Wallet[];
  categories: readonly Category[];
  variant: "aside" | "drawer" | "sheet";
  onEdit(): void;
  onDelete(): void;
}) {
  const { t, i18n } = useTranslation();
  const { transaction, variant } = props;

  const title = transactionTitle(transaction, t);
  const note = transactionNote(transaction);
  const wallet = walletOf(transaction, props.wallets);
  const category = props.categories.find((candidate) => candidate.id === transaction.category_id);
  const categoryLabel = category ? categoryName(category, t) : t("categories.none");
  const date = new Date(transaction.occurred_at).toLocaleDateString(i18n.language, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const converted =
    transaction.converted?.status === "ok" &&
    transaction.converted.currency !== transaction.settlement_currency
      ? formatMoney(transaction.converted.amount, transaction.converted.currency, {
          locale: i18n.language,
          signDisplay: "exceptZero",
        })
      : null;
  const automatic =
    transaction.category_id !== null &&
    transaction.category_source !== null &&
    transaction.category_source !== "manual";
  const big = variant === "aside" ? "h-11 rounded-12" : "h-12 rounded-14";

  return (
    <div className="grid gap-4.5">
      <div className="flex items-center gap-3.5">
        <span
          aria-hidden
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-14 text-14 font-extrabold",
            avatarStyle(title),
          )}
        >
          {initials(title)}
        </span>

        <div className="grid min-w-0 gap-0.5">
          <h2 className="truncate text-18 font-extrabold">{title}</h2>

          <span className="text-13 text-muted-foreground">{date}</span>
        </div>
      </div>

      <div className="grid gap-1.5">
        <div className="text-34 font-extrabold tracking-brand tabular-nums">
          <TransactionAmount
            transaction={transaction}
            className="text-34 font-extrabold"
            convertedClassName="hidden"
          />
        </div>

        {converted ? (
          <p className="text-13 text-muted-foreground">
            {converted} · {t("transactions.detail.rateNote")}
          </p>
        ) : null}
      </div>

      <dl className="grid gap-px overflow-hidden rounded-16 bg-border">
        <Row label={t("transactions.detail.category")} value={categoryLabel} />

        <Row label={t("transactions.detail.wallet")} value={wallet?.name ?? "—"} />

        <Row
          label={t("transactions.detail.source")}
          value={t(`transactions.sources.${transaction.source}`)}
        />

        {variant !== "aside" ? (
          <Row
            label={t("transactions.detail.note")}
            value={note || t("transactions.detail.noNote")}
          />
        ) : null}
      </dl>

      {variant === "aside" ? (
        <div className="grid gap-1.5">
          <label htmlFor="detail-note" className="text-13 font-semibold text-muted-foreground">
            {t("transactions.detail.note")}
          </label>

          <Input
            id="detail-note"
            readOnly
            value={note}
            placeholder={t("transactions.detail.noNote")}
          />
        </div>
      ) : null}

      {variant !== "aside" && automatic ? (
        <p className="rounded-14 border border-accent-from/30 bg-accent-from/8 px-3.5 py-3 text-13 leading-normal text-chip-foreground">
          {t(`transactions.detail.rule.${transaction.category_source as "mcc"}`, {
            name: transaction.merchant_key ?? title,
            category: categoryLabel,
          })}
        </p>
      ) : null}

      <div className="flex gap-2.5">
        <Button variant="secondary" className={cn("flex-1", big)} onClick={props.onEdit}>
          {t("transactions.detail.edit")}
        </Button>

        <Button variant="destructive" className={cn("flex-1", big)} onClick={props.onDelete}>
          {t("transactions.detail.delete")}
        </Button>
      </div>
    </div>
  );
}
