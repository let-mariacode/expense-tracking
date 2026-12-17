import type { TFunction } from "i18next";

import type { Wallet } from "@/api/schemas.ts";
import { AVATAR_STYLES } from "@/features/transactions/view.ts";
import { sumAmounts } from "@/lib/money.ts";

const WALLET_COLOR_ORDER = [0, 1, 4, 3, 5, 6, 2, 7] as const;

export function walletColor(id: string): string {
  let hash = 0;

  for (const char of id) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;

  const index = WALLET_COLOR_ORDER[hash % WALLET_COLOR_ORDER.length] ?? 0;

  return AVATAR_STYLES[index] ?? AVATAR_STYLES[0];
}

const SYMBOLS: Record<string, string> = { UAH: "₴", USD: "$", EUR: "€" };

export function currencySymbol(currency: string): string {
  return SYMBOLS[currency] ?? currency;
}

export function walletKind(wallet: Wallet, t: TFunction): string {
  const kind = t(`wallets.kinds.${wallet.type}`);

  return wallet.currency === "UAH" ? kind : `${kind}, ${wallet.currency}`;
}

export function balanceIn(wallet: Wallet, displayCurrency: string): string | null {
  if (wallet.currency === displayCurrency) return wallet.balance;

  const converted = wallet.converted_balance;

  return converted?.status === "ok" && converted.currency === displayCurrency
    ? converted.amount
    : null;
}

export function totalIn(wallets: readonly Wallet[], displayCurrency: string): string | null {
  const parts = wallets.map((wallet) => balanceIn(wallet, displayCurrency));

  return parts.every((part): part is string => part !== null) ? sumAmounts(parts) : null;
}

export function totalsByCurrency(wallets: readonly Wallet[]): [string, string][] {
  const groups = new Map<string, string[]>();

  for (const wallet of wallets) {
    groups.set(wallet.currency, [...(groups.get(wallet.currency) ?? []), wallet.balance]);
  }

  return [...groups].map(([currency, list]) => [currency, sumAmounts(list)]);
}
