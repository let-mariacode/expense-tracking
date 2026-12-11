/**
 * Builds a small text-only PDF for the import tests: every given line is a
 * list of cells placed at an x position (PDF units) on that line. Standard
 * Helvetica, no embedded fonts, so no font data is needed to read it back.
 */
export interface TestPdfCell {
  text: string;
  x: number;
}

export type TestPdfLine = TestPdfCell[];

const escapePdfText = (text: string) => text.replace(/[\\()]/g, (char) => `\\${char}`);

/** Pages of lines, top to bottom; a line is a list of cells. */
export function buildPdf(pages: TestPdfLine[][]): Buffer {
  const objects: string[] = [];

  const add = (body: string) => objects.push(body) && objects.length;

  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  const kids: number[] = [];

  for (const lines of pages) {
    const content = lines
      .map((line, index) =>
        line
          .map(
            (cell) =>
              `BT /F1 10 Tf 1 0 0 1 ${cell.x} ${780 - index * 14} Tm (${escapePdfText(cell.text)}) Tj ET`,
          )
          .join("\n"),
      )
      .join("\n");

    const stream = add(
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    );

    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  }

  objects[pagesId - 1] =
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] >>`;

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];

  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xref = Buffer.byteLength(out);

  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return Buffer.from(out, "latin1");
}
