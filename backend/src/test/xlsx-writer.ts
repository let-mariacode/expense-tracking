import { crc32, deflateRawSync } from "node:zlib";

/** What a test cell can hold. A `Date`-like value is written as the serial number, as Excel stores it. */
export type TestCell = string | number | null | { inline: string } | { text: string };

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function columnName(index: number): string {
  let name = "";

  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
  }

  return name;
}

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];

  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(content);
    const packed = deflateRawSync(data);
    const checksum = crc32(data);

    const local = Buffer.alloc(30);

    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);

    locals.push(local, nameBytes, packed);

    const entry = Buffer.alloc(46);

    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(checksum, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);

    directory.push(entry, nameBytes);

    offset += 30 + nameBytes.length + packed.length;
  }

  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);

  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, central, end]);
}

/**
 * A minimal but valid XLSX workbook with one sheet, for tests. Strings are
 * written as shared strings, `{ inline }` as inline strings, numbers as
 * numbers; `null` leaves the cell out. `rowOffset` leaves that many empty rows
 * at the top (rows are numbered, so the file has gaps like a real one).
 */
export function buildXlsx(
  rows: TestCell[][],
  options: { hiddenFirstSheet?: boolean } = {},
): Buffer {
  const shared: string[] = [];

  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell, columnIndex) => {
          if (cell === null) return "";

          const ref = `${columnName(columnIndex)}${rowIndex + 1}`;

          if (typeof cell === "number") return `<c r="${ref}"><v>${cell}</v></c>`;

          if (typeof cell === "object" && "inline" in cell) {
            return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.inline)}</t></is></c>`;
          }

          const text = typeof cell === "string" ? cell : cell.text;

          shared.push(text);

          return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
        })
        .join("");

      return cells === "" ? "" : `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join("");

  const sheets = options.hiddenFirstSheet
    ? `<sheet name="Hidden" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Statement" sheetId="1" r:id="rId1"/>`
    : `<sheet name="Statement" sheetId="1" r:id="rId1"/>`;

  const hiddenRel = options.hiddenFirstSheet
    ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>`
    : "";

  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

  return zip({
    "[Content_Types].xml": `${header}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
    "_rels/.rels": `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${header}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${hiddenRel}</Relationships>`,
    "xl/sharedStrings.xml": `${header}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `${header}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
    ...(options.hiddenFirstSheet
      ? {
          "xl/worksheets/sheet2.xml": `${header}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>`,
        }
      : {}),
  });
}
