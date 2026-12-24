import type { GenericMappingInput } from "../../api/schemas.ts";

export type PdfDraft = Partial<GenericMappingInput>;

export const COLUMN_ROLES = [
  "date",
  "time",
  "description",
  "amount",
  "debit",
  "credit",
  "currency",
  "settlement_amount",
  "balance",
] as const;

export type ColumnRole = (typeof COLUMN_ROLES)[number];

export const blankDraft: PdfDraft = {
  header_row: 1,
  date_format: "DD.MM.YYYY",
  time_zone: "Europe/Kyiv",
  decimal_separator: "auto",
};

/** The mapping to send, once it names a date and either one amount column or both of two. */
export function completeMapping(draft: PdfDraft): GenericMappingInput | undefined {
  const amounts =
    draft.amount !== undefined || (draft.debit !== undefined && draft.credit !== undefined);

  if (draft.date === undefined || !amounts) return undefined;

  return { ...blankDraft, ...draft } as GenericMappingInput;
}

/** Puts a role on a column, or takes it off. One amount column and a pair of them exclude each other. */
export function assignColumn(draft: PdfDraft, role: ColumnRole, column: number | undefined) {
  const next: PdfDraft = { ...draft };

  if (column === undefined) delete next[role];
  else next[role] = column;

  if (column !== undefined && role === "amount") {
    delete next.debit;
    delete next.credit;
  }

  if (column !== undefined && (role === "debit" || role === "credit")) {
    delete next.amount;
    delete next.invert_sign;
  }

  return next;
}

/** The 1-based column a reference points at; a saved mapping may name it by its header. */
export function columnNumber(ref: string | number | undefined, columns: readonly string[]) {
  if (typeof ref !== "string") return ref;

  const index = columns.indexOf(ref);

  return index < 0 ? undefined : index + 1;
}
