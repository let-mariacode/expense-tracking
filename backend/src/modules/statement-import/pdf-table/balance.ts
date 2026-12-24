import { Decimal } from "../../../shared/money/decimal.js";
import { serializeMoney } from "../../../shared/money/money.js";
import type { RowOutcome } from "../types.js";

export interface BalanceMismatch {
  rowNumber: number;
  expected: string;
  actual: string;
}

export interface BalanceCheck {
  /** How many neighbouring pairs of rows could be compared. */
  checked: number;
  mismatches: BalanceMismatch[];
}

/**
 * The balance before a row plus its amount must give the balance after it. Statements go either
 * oldest or newest first: the direction that fits more rows is the one reported.
 */
export function checkBalances(outcomes: readonly RowOutcome[], currency: string): BalanceCheck {
  const forward: BalanceCheck = { checked: 0, mismatches: [] };
  const backward: BalanceCheck = { checked: 0, mismatches: [] };

  const note = (check: BalanceCheck, rowNumber: number, expected: Decimal, actual: Decimal) => {
    check.checked++;

    if (expected.eq(actual)) return;

    check.mismatches.push({
      rowNumber,
      expected: serializeMoney(expected, currency),
      actual: serializeMoney(actual, currency),
    });
  };

  let previous: { balance: Decimal; amount: Decimal } | undefined;

  for (const outcome of outcomes) {
    if (outcome.kind !== "transaction" || outcome.balanceAfter === undefined) {
      previous = undefined;

      continue;
    }

    const current = {
      balance: new Decimal(outcome.balanceAfter),
      amount: new Decimal(outcome.transaction.settlementAmount),
    };

    if (previous) {
      note(forward, outcome.rowNumber, previous.balance.plus(current.amount), current.balance);
      note(backward, outcome.rowNumber, previous.balance.minus(previous.amount), current.balance);
    }

    previous = current;
  }

  return backward.mismatches.length < forward.mismatches.length ? backward : forward;
}
