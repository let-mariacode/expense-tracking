import type { TranslationKey } from "../../i18n/index.ts";

const FAILURE: Record<string, TranslationKey> = {
  layout_not_recognized: "imports.failure.layout_not_recognized",
  mapping_column_not_found: "imports.failure.mapping_column_not_found",
  invalid_mapping: "imports.failure.invalid_mapping",
  invalid_xlsx: "imports.failure.invalid_xlsx",
  invalid_pdf: "imports.failure.invalid_pdf",
  pdf_encrypted: "imports.failure.pdf_encrypted",
  pdf_no_text: "imports.failure.pdf_no_text",
  too_many_pages: "imports.failure.too_many_pages",
  pdf_not_supported: "imports.failure.pdf_not_supported",
  malformed_csv: "imports.failure.malformed_csv",
  too_many_rows: "imports.failure.too_many_rows",
  parse_failed: "imports.failure.parse_failed",
  file_missing: "imports.failure.file_missing",
  wallet_not_found: "imports.failure.wallet_not_found",
  queue_unavailable: "imports.failure.queue_unavailable",
  expired: "imports.failure.expired",
};

const ROW: Record<string, TranslationKey> = {
  broken_quote: "imports.row.broken_quote",
  column_count: "imports.row.column_count",
  invalid_date: "imports.row.invalid_date",
  invalid_amount: "imports.row.invalid_amount",
  invalid_currency: "imports.row.invalid_currency",
  unsupported_currency: "imports.row.unsupported_currency",
  currency_mismatch: "imports.row.currency_mismatch",
  sign_mismatch: "imports.row.sign_mismatch",
  amount_mismatch: "imports.row.amount_mismatch",
  settlement_required: "imports.row.settlement_required",
  zero_amount: "imports.row.zero_amount",
  state_pending: "imports.row.state_pending",
  state_reverted: "imports.row.state_reverted",
  state_declined: "imports.row.state_declined",
};

export const failureKey = (code: string): TranslationKey =>
  FAILURE[code] ?? "imports.failure.unknown";

/** The column names the server found instead of the expected ones, when its message lists them. */
export const foundColumns = (message: string | undefined): string | undefined =>
  message?.split("Found columns: ")[1];

export const rowKey = (code: string | null): TranslationKey =>
  (code ? ROW[code] : undefined) ?? "imports.row.unknown";
