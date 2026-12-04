import type { StatementParser } from "../types.js";
import { genericMappingSchema } from "./generic.mapping.js";
import { createGenericParser } from "./generic.parser.js";
import { privatbankParser } from "./privatbank.parser.js";
import { revolutParser } from "./revolut.parser.js";
import { StatementFileError } from "../types.js";

export type BankFormat = "privatbank" | "revolut" | "generic";

/** The parser of a format. The generic one needs the user's column mapping. */
export function getParser(
  format: BankFormat,
  mapping: Record<string, unknown> | null,
): StatementParser {
  if (format === "privatbank") return privatbankParser;

  if (format === "revolut") return revolutParser;

  const parsed = genericMappingSchema.safeParse(mapping);

  if (!parsed.success) {
    throw new StatementFileError(
      "invalid_mapping",
      "The column mapping of the generic format is missing or invalid",
    );
  }

  return createGenericParser(parsed.data);
}
