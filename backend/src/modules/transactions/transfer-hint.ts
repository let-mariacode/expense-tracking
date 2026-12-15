import { TRANSFER_MCC } from "../categorization/mcc.js";

/**
 * Whether a transaction that is not yet linked looks like one side of a
 * movement between the user's own wallets (a transfer, a top-up, a cash
 * withdrawal). Nothing is linked automatically (Q12): this only asks the user
 * to look. The bank's original code counts too, because a bank may re-code a
 * transfer as an ordinary purchase. Money only goes in or out of a savings jar
 * by a transfer, so any unlinked movement of a jar looks like one.
 */
export function looksLikeTransfer(
  row: {
    mcc: string | null;
    originalMcc: string | null;
    transferTransactionId: string | null;
  },
  inJar = false,
): boolean {
  if (row.transferTransactionId) return false;

  if (inJar) return true;

  return [row.mcc, row.originalMcc].some((code) => code !== null && TRANSFER_MCC.has(Number(code)));
}
