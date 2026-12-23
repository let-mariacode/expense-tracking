import type { TFunction } from "i18next";

import type { Category, Transaction, Wallet } from "@/api/schemas.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { formatMoney, sumAmounts } from "@/lib/money.ts";

export const AVATAR_STYLES = [
  "bg-avatar-1/18 text-avatar-1",
  "bg-avatar-2/18 text-avatar-2",
  "bg-avatar-3/18 text-avatar-3",
  "bg-avatar-4/18 text-avatar-4",
  "bg-avatar-5/18 text-avatar-5",
  "bg-avatar-6/18 text-avatar-6",
  "bg-avatar-7/18 text-avatar-7",
  "bg-avatar-8/18 text-avatar-8",
] as const;

export function avatarStyle(seed: string): string {
  let hash = 0;

  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;

  return AVATAR_STYLES[hash % AVATAR_STYLES.length] ?? AVATAR_STYLES[0];
}

export function initials(name: string): string {
  return [...name.trim()].slice(0, 2).join("").toUpperCase();
}

export function transactionTitle(transaction: Transaction, t: TFunction): string {
  return (
    transaction.merchant_name?.trim() ||
    transaction.description.trim() ||
    (transaction.transfer_transaction_id
      ? t("transactions.transfer.untitled")
      : t("transactions.noDescription"))
  );
}

export function transactionNote(transaction: Transaction): string {
  const merchant = transaction.merchant_name?.trim();
  const description = transaction.description.trim();

  return merchant && description !== merchant ? description : merchant ? "" : "";
}

export function isIncome(transaction: Transaction): boolean {
  return !transaction.settlement_amount.startsWith("-");
}

export function walletOf(transaction: Transaction, wallets: readonly Wallet[]): Wallet | undefined {
  return wallets.find((wallet) => wallet.id === transaction.wallet_id);
}

export function categoryOf(
  transaction: Transaction,
  categories: readonly Category[],
  t: TFunction,
): string | undefined {
  const nameOf = (id: string | null) => {
    const category = categories.find((candidate) => candidate.id === id);

    return category ? categoryName(category, t) : undefined;
  };

  // A split purchase is what its parts say, not what it was before the split.
  const parts = transaction.splits ?? [];

  if (parts.length === 0) return nameOf(transaction.category_id);

  const names = parts.map((part) => nameOf(part.category_id) ?? t("analytics.uncategorized"));

  return [...new Set(names)].join(", ");
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dayKey(iso: string): string {
  const date = new Date(iso);

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export interface DayGroup {
  day: string;
  rows: Transaction[];
}

export function groupByDay(rows: readonly Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];

  for (const row of rows) {
    const day = dayKey(row.occurred_at);
    const last = groups.at(-1);

    if (last && last.day === day) last.rows.push(row);
    else groups.push({ day, rows: [row] });
  }

  return groups;
}

export const countsAsMoney = (transaction: Transaction) =>
  transaction.transfer_transaction_id === null;

export function totalsByCurrency(rows: readonly Transaction[]): Map<string, string> {
  const amounts = new Map<string, string[]>();

  for (const row of rows.filter(countsAsMoney)) {
    amounts.set(row.settlement_currency, [
      ...(amounts.get(row.settlement_currency) ?? []),
      row.settlement_amount,
    ]);
  }

  return new Map([...amounts].map(([currency, list]) => [currency, sumAmounts(list)]));
}

export function dayTotalLabel(rows: readonly Transaction[], locale: string, and: string): string {
  return [...totalsByCurrency(rows)]
    .map(([currency, total]) =>
      formatMoney(total, currency, { locale, signDisplay: "exceptZero", trimWhole: true }),
    )
    .join(` ${and} `);
}

export function summarize(
  rows: readonly Transaction[],
  displayCurrency: string,
): { income: string; expenses: string; net: string } | null {
  const income: string[] = [];
  const expenses: string[] = [];

  for (const row of rows.filter(countsAsMoney)) {
    let amount: string;

    if (row.settlement_currency === displayCurrency) amount = row.settlement_amount;
    else if (row.converted?.status === "ok" && row.converted.currency === displayCurrency)
      amount = row.converted.amount;
    else return null;

    (amount.startsWith("-") ? expenses : income).push(amount);
  }

  const incomeTotal = sumAmounts(income);
  const expenseTotal = sumAmounts(expenses);

  return {
    income: incomeTotal,
    expenses: expenseTotal,
    net: sumAmounts([incomeTotal, expenseTotal]),
  };
}
