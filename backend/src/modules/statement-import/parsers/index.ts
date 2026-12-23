import type { StatementParser } from "../types.js";
import { StatementFileError } from "../types.js";

import { genericMappingSchema } from "./generic.mapping.js";
import { createGenericParser } from "./generic.parser.js";
import { privatbankParser } from "./privatbank.parser.js";
import { revolutParser } from "./revolut.parser.js";
import { wiseParser } from "./wise.parser.js";

export type BankFormat = "privatbank" | "revolut" | "wise" | "generic";

/** The row the header is on, where the format or the mapping says so. */
export function headerRowOf(
  format: BankFormat,
  mapping: Record<string, unknown> | null,
): number | undefined {
  if (format === "revolut") return 1;

  if (format !== "generic") return undefined;

  return genericMappingSchema.safeParse(mapping).data?.header_row || undefined;
}

export function getParser(
  format: BankFormat,
  mapping: Record<string, unknown> | null,
): StatementParser {
  if (format === "privatbank") return privatbankParser;

  if (format === "revolut") return revolutParser;

  if (format === "wise") return wiseParser;

  const parsed = genericMappingSchema.safeParse(mapping);

  if (!parsed.success) {
    throw new StatementFileError(
      "invalid_mapping",
      "The column mapping of the generic format is missing or invalid",
    );
  }

  return createGenericParser(parsed.data);
}
