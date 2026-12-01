import { invalidField } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { hasValidMinorUnits, serializeMoney } from "../../shared/money/money.js";

export interface AmountsInput {
  amount: string;
  currency: string;
  walletCurrency: string;
  settlementAmount?: string | undefined;
}

export interface Amounts {
  amount: string;
  settlementAmount: string;
}

function parseAmount(field: string, value: string, currency: string): Decimal {
  const parsed = new Decimal(value);

  if (parsed.isZero()) throw invalidField(field, "Amount must not be zero");

  if (!hasValidMinorUnits(parsed, currency)) {
    throw invalidField(field, `Too many decimal places for ${currency}`);
  }

  return parsed;
}

/**
 * The amount rules of a manually entered transaction. Amounts are signed
 * (negative = money out).
 *
 * - Same currency as the wallet: the settlement amount is the amount.
 * - Another currency: the caller must say what the wallet was charged. It is
 *   never derived from an exchange rate.
 */
export function resolveAmounts(input: AmountsInput): Amounts {
  const amount = parseAmount("amount", input.amount, input.currency);
  const serialized = serializeMoney(amount, input.currency);

  if (input.currency === input.walletCurrency) {
    if (input.settlementAmount !== undefined && !amount.eq(new Decimal(input.settlementAmount))) {
      throw invalidField(
        "settlement_amount",
        "Must equal the amount when the currency is the wallet currency",
      );
    }

    return { amount: serialized, settlementAmount: serialized };
  }

  if (input.settlementAmount === undefined) {
    throw invalidField(
      "settlement_amount",
      "Required when the currency differs from the wallet currency",
    );
  }

  const settlement = parseAmount("settlement_amount", input.settlementAmount, input.walletCurrency);

  if (settlement.isNegative() !== amount.isNegative()) {
    throw invalidField("settlement_amount", "Must have the same sign as the amount");
  }

  return {
    amount: serialized,
    settlementAmount: serializeMoney(settlement, input.walletCurrency),
  };
}
