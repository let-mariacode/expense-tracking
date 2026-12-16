import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { StatementFileError, type PdfCell, type PdfLine } from "../types.js";

/** Pages read from one PDF; more is refused rather than silently cut. */
export const MAX_PDF_PAGES = 300;

/** Text pieces read from one PDF (a guard against a PDF built to be slow). */
export const MAX_PDF_TEXT_ITEMS = 500_000;

/** Two pieces on one line closer than this many font heights are one cell. */
const CELL_GAP_FACTOR = 1.2;

/** Pieces whose baselines differ by less than this many font heights are on one line. */
const LINE_TOLERANCE_FACTOR = 0.5;

interface Piece {
  text: string;
  x0: number;
  x1: number;
  y: number;
  height: number;
}

/**
 * The text of a PDF statement as lines of cells, with the position of every
 * cell, top to bottom, page after page. A PDF has no table: this groups the
 * text pieces by baseline into lines and, within a line, joins pieces that
 * touch into one cell. Nothing is rendered and no script of the PDF runs
 * (PDF.js does not run the JavaScript of a PDF in Node).
 *
 * A scanned (image only) PDF has no text and gives no lines.
 */
export async function readPdf(bytes: Uint8Array): Promise<PdfLine[]> {
  // PDF.js takes ownership of the buffer it is given: pass a copy.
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
      const content = await page.getTextContent();
      const pieces: Piece[] = [];

      for (const item of content.items) {
        if (!("str" in item) || item.str.trim() === "") continue;

        if (++items > MAX_PDF_TEXT_ITEMS) {
          throw new StatementFileError("too_many_rows", "The PDF has too much text");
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
  // Top of the page first (PDF y grows upwards).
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
        // Pieces that touch: a space only when the gap is wider than a hair.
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
