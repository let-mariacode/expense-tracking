import { TRANSFER_MCC } from "../categorization/mcc.js";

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
