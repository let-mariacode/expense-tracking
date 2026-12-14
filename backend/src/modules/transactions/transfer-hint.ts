import { TRANSFER_MCC } from "../categorization/mcc.js";

/**
 * Whether a transaction that is not yet linked looks like one side of a
 * movement between the user's own wallets (a transfer, a top-up, a cash
 * withdrawal). Nothing is linked automatically (Q12): this only asks the user
 * to look. The bank's original code counts too, because a bank may re-code a
 * transfer as an ordinary purchase.
 */
export function looksLikeTransfer(row: {
  mcc: string | null;
  originalMcc: string | null;
  transferTransactionId: string | null;
}): boolean {
  if (row.transferTransactionId) return false;

  return [row.mcc, row.originalMcc].some((code) => code !== null && TRANSFER_MCC.has(Number(code)));
}
