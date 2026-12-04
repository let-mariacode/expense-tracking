import type { GenericMappingInput } from "../../api/schemas.ts";
import type { TranslationKey } from "../../i18n/index.ts";

/** The text fields of the generic mapping form. */
export interface MappingForm {
  headerRow: string;
  date: string;
  time: string;
  dateFormat: GenericMappingInput["date_format"];
  timeZone: string;
  description: string;
  amountMode: "single" | "split";
  amount: string;
  debit: string;
  credit: string;
  invertSign: boolean;
  currency: string;
  settlement: string;
  externalId: string;
  decimalSeparator: GenericMappingInput["decimal_separator"];
}

export const emptyMappingForm: MappingForm = {
  headerRow: "1",
  date: "",
  time: "",
  dateFormat: "ISO",
  timeZone: "Europe/Kyiv",
  description: "",
  amountMode: "single",
  amount: "",
  debit: "",
  credit: "",
  invertSign: false,
  currency: "",
  settlement: "",
  externalId: "",
  decimalSeparator: "auto",
};

/** A column given as a number is its position (A is 1); anything else is the text of its header. */
export function columnRef(text: string): string | number | undefined {
  const trimmed = text.trim();

  if (trimmed === "") return undefined;

  return /^\d{1,3}$/.test(trimmed) ? Number(trimmed) : trimmed;
}

export type MappingResult =
  | { ok: true; mapping: GenericMappingInput }
  | { ok: false; error: TranslationKey };

/** The mapping the backend takes, or the first thing that is wrong with the form. */
export function buildMapping(form: MappingForm): MappingResult {
  const headerRow = /^\d{1,3}$/.test(form.headerRow.trim()) ? Number(form.headerRow.trim()) : -1;

  if (headerRow < 0 || headerRow > 100)
    return { ok: false, error: "imports.mapping.headerRowInvalid" };

  const date = columnRef(form.date);

  if (date === undefined) return { ok: false, error: "imports.mapping.dateRequired" };

  const refs = {
    time: columnRef(form.time),
    description: columnRef(form.description),
    amount: columnRef(form.amount),
    debit: columnRef(form.debit),
    credit: columnRef(form.credit),
    currency: columnRef(form.currency),
    settlement_amount: columnRef(form.settlement),
    external_id: columnRef(form.externalId),
  };

  if (form.amountMode === "single" && refs.amount === undefined) {
    return { ok: false, error: "imports.mapping.amountRequired" };
  }

  if (form.amountMode === "split" && (refs.debit === undefined || refs.credit === undefined)) {
    return { ok: false, error: "imports.mapping.debitCreditRequired" };
  }

  const columns = [date, ...Object.values(refs)];

  if (headerRow === 0 && columns.some((ref) => typeof ref === "string")) {
    return { ok: false, error: "imports.mapping.namesNeedHeader" };
  }

  const timeZone = form.timeZone.trim();

  if (!/^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)) {
    return { ok: false, error: "imports.mapping.timeZoneInvalid" };
  }

  const mapping: GenericMappingInput = {
    header_row: headerRow,
    date,
    date_format: form.dateFormat,
    time_zone: timeZone,
    decimal_separator: form.decimalSeparator,
  };

  if (refs.time !== undefined) mapping.time = refs.time;
  if (refs.description !== undefined) mapping.description = refs.description;
  if (refs.currency !== undefined) mapping.currency = refs.currency;
  if (refs.settlement_amount !== undefined) mapping.settlement_amount = refs.settlement_amount;
  if (refs.external_id !== undefined) mapping.external_id = refs.external_id;

  if (form.amountMode === "single") {
    mapping.amount = refs.amount as string | number;

    if (form.invertSign) mapping.invert_sign = true;
  } else {
    mapping.debit = refs.debit as string | number;
    mapping.credit = refs.credit as string | number;
  }

  return { ok: true, mapping };
}
