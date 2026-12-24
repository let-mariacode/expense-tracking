import { eq, sql } from "drizzle-orm";

import type { Database } from "../../../infrastructure/database/client.js";
import { pdfTemplates } from "../../../infrastructure/database/schema/index.js";
import { genericMappingSchema, type GenericMapping } from "../parsers/generic.mapping.js";
import type { PdfLine } from "../types.js";

import { signatureOf } from "./header.js";
import type { PdfTable } from "./table.js";

export async function loadTemplates(
  db: Database,
  userId: string,
): Promise<Map<string, GenericMapping>> {
  const rows = await db.select().from(pdfTemplates).where(eq(pdfTemplates.userId, userId));

  return new Map(
    rows.flatMap((row) => {
      const parsed = genericMappingSchema.safeParse(row.mapping);

      return parsed.success ? [[row.signature, parsed.data] as const] : [];
    }),
  );
}

/** The first line of the header identifies the layout of a bank. */
export const templateSignature = (lines: readonly PdfLine[], table: PdfTable) =>
  signatureOf((lines[table.headerLine - 1]?.cells ?? []).map((cell) => cell.text));

export async function saveTemplate(
  db: Database,
  userId: string,
  signature: string,
  mapping: GenericMapping,
): Promise<void> {
  // The place of the header differs from one statement to the next: it is searched for each time.
  const { pdf_header_line: _line, ...kept } = mapping;

  await db
    .insert(pdfTemplates)
    .values({ userId, signature, mapping: kept })
    .onConflictDoUpdate({
      target: [pdfTemplates.userId, pdfTemplates.signature],
      set: { mapping: kept, updatedAt: sql`now()` },
    });
}
