import { z } from "zod";

import { DEFAULT_TIME_ZONE, timeZoneSchema } from "../../../shared/validation/timezone.js";
import { DATE_FORMATS } from "../values.js";

const columnRefSchema = z.union([
  z.number().int().min(1).max(100),
  z.string().trim().min(1).max(100),
]);

export const genericMappingSchema = z
  .object({
    header_row: z
      .number()
      .int()
      .min(0)
      .max(100)
      .default(1)
      .describe("Row number of the header, 0 when the file has none. Data starts on the next row"),
    date: columnRefSchema,
    time: columnRefSchema.optional().describe("Only when the time is in a column of its own"),
    date_format: z.enum(DATE_FORMATS).describe("ISO is YYYY-MM-DD, optionally with a time"),
    time_zone: timeZoneSchema
      .default(DEFAULT_TIME_ZONE)
      .describe("Time zone of the times in the file"),
    description: columnRefSchema.optional(),
    amount: columnRefSchema.optional().describe("Signed: negative is money out"),
    debit: columnRefSchema.optional().describe("Money out, as a positive number"),
    credit: columnRefSchema.optional().describe("Money in, as a positive number"),
    invert_sign: z
      .boolean()
      .default(false)
      .describe("For files that list expenses as positive amounts. Only with `amount`"),
    currency: columnRefSchema.optional().describe("Defaults to the wallet currency"),
    settlement_amount: columnRefSchema
      .optional()
      .describe("What the wallet was charged; required for rows in another currency"),
    external_id: columnRefSchema.optional().describe("The bank's own transaction id"),
    decimal_separator: z.enum(["auto", ".", ","]).default("auto"),
    balance: columnRefSchema.optional().describe("The balance after the operation"),
    pdf_header_line: z
      .number()
      .int()
      .min(1)
      .max(2000)
      .optional()
      .describe(
        "PDF only: the header's number among the text lines, when it is not found by itself",
      ),
  })
  .strict()
  .superRefine((mapping, context) => {
    const hasAmount = mapping.amount !== undefined;
    const hasSplit = mapping.debit !== undefined || mapping.credit !== undefined;

    if (hasAmount === hasSplit) {
      context.addIssue({
        code: "custom",
        message: "Give either `amount`, or `debit` and `credit`",
        path: ["amount"],
      });
    }

    if (hasSplit && (mapping.debit === undefined || mapping.credit === undefined)) {
      context.addIssue({
        code: "custom",
        message: "`debit` and `credit` go together",
        path: ["debit"],
      });
    }

    if (mapping.invert_sign && !hasAmount) {
      context.addIssue({
        code: "custom",
        message: "`invert_sign` only applies to `amount`",
        path: ["invert_sign"],
      });
    }

    const named = [
      mapping.date,
      mapping.time,
      mapping.description,
      mapping.amount,
      mapping.debit,
      mapping.credit,
      mapping.currency,
      mapping.settlement_amount,
      mapping.external_id,
      mapping.balance,
    ].some((ref) => typeof ref === "string");

    if (named && mapping.header_row === 0) {
      context.addIssue({
        code: "custom",
        message: "Columns can only be named when the file has a header row",
        path: ["header_row"],
      });
    }
  });

export type GenericMapping = z.infer<typeof genericMappingSchema>;
