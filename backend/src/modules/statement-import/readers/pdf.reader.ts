import { constants, inflateSync } from "node:zlib";

import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { StatementFileError, type PdfCell, type PdfLine } from "../types.js";

import { MAX_PDF_INFLATED_BYTES } from "./limits.js";

export const MAX_PDF_PAGES = 300;

export const MAX_PDF_TEXT_ITEMS = 500_000;

const MAX_PACKED_LAYERS = 8;

const CELL_GAP_FACTOR = 1.2;

const LINE_TOLERANCE_FACTOR = 0.5;

type TextContent = Awaited<
  ReturnType<
    Awaited<
      ReturnType<Awaited<ReturnType<typeof getDocument>["promise"]>["getPage"]>
    >["getTextContent"]
  >
>;

interface Piece {
  text: string;
  x0: number;
  x1: number;
  y: number;
  height: number;
}

/**
 * Refuses a file whose compressed streams unpack to more than `limit`. The unpacked bytes live
 * outside the JavaScript heap, so the memory limit of the reading thread does not cover them.
 */
export function assertInflatedSize(bytes: Uint8Array, limit = MAX_PDF_INFLATED_BYTES): void {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let left = limit;

  let from = 0;

  for (;;) {
    const keyword = file.indexOf("stream", from);

    if (keyword === -1) return;

    from = keyword + "stream".length;

    // The word also ends "endstream", and data begins after the line break that follows it.
    if (file.toString("latin1", keyword - 3, keyword) === "end") continue;

    const start = file[from] === 0x0d ? from + 2 : from + 1;

    const end = file.indexOf("endstream", start);

    if (end === -1) return;

    let data: Uint8Array = file.subarray(start, end);

    // A stream may be packed more than once, so what comes out is unpacked again.
    for (let layer = 0; layer < MAX_PACKED_LAYERS && left >= 0; layer++) {
      try {
        data = inflateSync(data, {
          maxOutputLength: Math.max(left, 1),
          finishFlush: constants.Z_SYNC_FLUSH,
        });

        left -= data.length;
      } catch (err) {
        // Anything else is a stream packed in another way, or not packed at all.
        if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") left = -1;

        break;
      }
    }

    if (left < 0) throw new StatementFileError("too_many_rows", "The PDF has too much content");

    from = end + "endstream".length;
  }
}

export async function readPdf(bytes: Uint8Array): Promise<PdfLine[]> {
  assertInflatedSize(bytes);

  const task = getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    verbosity: 0,
  });

  let document;

  try {
    document = await task.promise;
  } catch (err) {
    await task.destroy().catch(() => undefined);

    if ((err as { name?: string }).name === "PasswordException") {
      throw new StatementFileError("pdf_encrypted", "The PDF is protected with a password");
    }

    throw new StatementFileError("invalid_pdf", "The file is not a readable PDF");
  }

  try {
    if (document.numPages > MAX_PDF_PAGES) {
      throw new StatementFileError(
        "too_many_pages",
        `The PDF has more than ${MAX_PDF_PAGES} pages`,
      );
    }

    const lines: PdfLine[] = [];

    let items = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);

      const pieces: Piece[] = [];

      // Read in chunks, so that the limit stops a huge page before the whole of it is in memory.
      const reader = page.streamTextContent().getReader();

      for (;;) {
        const chunk = await reader.read();

        if (chunk.done) break;

        for (const item of (chunk.value as TextContent).items) {
          if (!("str" in item) || item.str.trim() === "") continue;

          if (++items > MAX_PDF_TEXT_ITEMS) {
            const err = new StatementFileError("too_many_rows", "The PDF has too much text");

            await reader.cancel(err).catch(() => undefined);

            throw err;
          }

          const x0 = Number(item.transform[4]);

          pieces.push({
            text: item.str,
            x0,
            x1: x0 + Number(item.width),
            y: Number(item.transform[5]),
            height: Math.max(Number(item.height) || 0, 1),
          });
        }
      }

      lines.push(...groupIntoLines(pieces, pageNumber));

      page.cleanup();
    }

    return lines;
  } catch (err) {
    if (err instanceof StatementFileError) throw err;

    throw new StatementFileError("invalid_pdf", "The file is not a readable PDF");
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

function groupIntoLines(pieces: Piece[], page: number): PdfLine[] {
  const sorted = pieces.toSorted((a, b) => b.y - a.y || a.x0 - b.x0);

  const rows: Piece[][] = [];

  for (const piece of sorted) {
    const row = rows.at(-1);

    const first = row?.[0];

    if (row && first && Math.abs(first.y - piece.y) <= first.height * LINE_TOLERANCE_FACTOR) {
      row.push(piece);
    } else {
      rows.push([piece]);
    }
  }

  return rows.map((row) => {
    const ordered = row.toSorted((a, b) => a.x0 - b.x0);

    const cells: PdfCell[] = [];

    for (const piece of ordered) {
      const last = cells.at(-1);

      if (last && piece.x0 - last.x1 <= piece.height * CELL_GAP_FACTOR) {
        const gap = piece.x0 - last.x1 > piece.height * 0.15 ? " " : "";

        last.text = `${last.text}${gap}${piece.text}`;
        last.x1 = Math.max(last.x1, piece.x1);
      } else {
        cells.push({ text: piece.text, x0: piece.x0, x1: piece.x1 });
      }
    }

    return {
      page,
      y: row[0]?.y ?? 0,
      cells: cells.map((cell) => ({ ...cell, text: cell.text.trim() })),
    };
  });
}
