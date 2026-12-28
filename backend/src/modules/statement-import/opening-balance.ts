import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";

import type { RowOutcome } from "./types.js";

export function inferOpeningBalance(outcomes: RowOutcome[], currency: string): string | undefined {
  let oldest: Extract<RowOutcome, { kind: "transaction" }> | undefined;

  let tied = false;

  for (const outcome of outcomes) {
    if (outcome.kind !== "transaction") continue;

    const time = outcome.transaction.occurredAt.getTime();

    if (!oldest || time < oldest.transaction.occurredAt.getTime()) {
      oldest = outcome;
      tied = false;
    } else if (time === oldest.transaction.occurredAt.getTime()) {
      tied = true;
    }
  }

  if (!oldest || tied || oldest.balanceAfter === undefined) return undefined;

  try {
    return serializeMoney(
      new Decimal(oldest.balanceAfter).minus(new Decimal(oldest.transaction.settlementAmount)),
      currency,
    );
  } catch {
    return undefined;
  }
}
