import { getMinorUnits, isSupportedCurrency } from "../../../shared/money/currencies.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { serializeMoney } from "../../../shared/money/money.js";
import type { NormalizedTransaction } from "../../statement-import/types.js";
import type { StatementItem } from "./client.js";
import { CURRENCY_BY_NUMBER } from "./currency-codes.js";

/** The supported currency of a numeric code, or undefined. */
export function currencyOf(numericCode: number): string | undefined {
  const code = CURRENCY_BY_NUMBER.get(numericCode);

  return code && isSupportedCurrency(code) ? code : undefined;
}

/** An integer amount in minor units as a decimal string with the currency's decimals. */
export function fromMinorUnits(amount: number, currency: string): string {
  const value = new Decimal(String(amount)).div(new Decimal(10).pow(getMinorUnits(currency)));

  return serializeMoney(value, currency);
}

/**
 * A statement item as the ingest pipeline takes it, or undefined when it moves
 * no money.
 *
 * The documentation calls `currencyCode` the account's currency; observed
 * responses put the operation's currency there (docs/phase-5-monobank.md). So
 * the account currency comes from the account list, and the item's code is
 * used for the original amount only when it is consistent: a supported
 * currency, the same sign, and equal amounts if it is the account currency.
 * Otherwise only the charged amount is recorded; the raw item keeps the rest.
 */
export function toTransaction(
  item: StatementItem,
  accountCurrency: string,
): NormalizedTransaction | undefined {
  if (item.amount === 0) return undefined;

  const operationCurrency = currencyOf(item.currencyCode);

  const consistent =
    operationCurrency !== undefined &&
    Math.sign(item.operationAmount) === Math.sign(item.amount) &&
    (operationCurrency !== accountCurrency || item.operationAmount === item.amount);

  const currency = consistent ? operationCurrency : accountCurrency;
  const settlementAmount = fromMinorUnits(item.amount, accountCurrency);

  return {
    occurredAt: new Date(item.time * 1000),
    amount: consistent ? fromMinorUnits(item.operationAmount, currency) : settlementAmount,
    currency,
    settlementAmount,
    description: item.description,
    providerTransactionId: item.id,
  };
}
