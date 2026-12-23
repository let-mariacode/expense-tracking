import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { buildXlsx } from "../../../test/xlsx-writer.js";
import { StatementFileError } from "../types.js";

import { decodeCsv, detectDelimiter, parseCsv, parseCsvContent, readCsv } from "./csv.reader.js";
import { detectFile } from "./sniff.js";
import { readXlsxIsolated } from "./xlsx.isolated.js";
import { readXlsx } from "./xlsx.reader.js";
import { openZip } from "./zip.js";

describe("CSV reader", () => {
  it("handles quotes, escaped quotes, line breaks inside quotes and CRLF", () => {
    const grid = parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n,,last', ",");

    expect(grid).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line1\nline2"],
      [null, null, "last"],
    ]);
  });

  it("keeps an empty quoted field as an empty string and an unquoted one as null", () => {
    expect(parseCsv('"",x', ",")).toEqual([["", "x"]]);
  });

  it("keeps a row with a quote that is never closed as one cell and reads on", () => {
    expect(parseCsvContent('a,b\r\n1,"x\r\n2,y\r\n', ",")).toEqual({
      grid: [["a", "b"], ['1,"x'], ["2", "y"]],
      broken: [1],
    });
  });

  it("does not let a stray quote swallow the rows up to the next quoted value", () => {
    expect(parseCsvContent('1,"x\n2,"y"\n3,z', ",")).toEqual({
      grid: [['1,"x'], ["2", "y"], ["3", "z"]],
      broken: [0],
    });
  });

  it("gives up on a file full of stray quotes", () => {
    expect(() => parseCsv('1,"x\n'.repeat(21), ",")).toThrowError(StatementFileError);
  });

  it("takes the separator from the header row when its number is known", () => {
    const text = "Date;Sum;Note\n1;2,5;a, b, c\n2;3,5;d, e, f\n3;4,5;g, h, i";

    expect(detectDelimiter(text, 1)).toBe(";");
  });

  it("detects the delimiter by the most consistent line shape", () => {
    expect(detectDelimiter("a;b;c\n1;2;3\n4;5;6\n")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3\n")).toBe("\t");
    expect(detectDelimiter("a,b,c\n1,2,3\n")).toBe(",");

    expect(
      detectDelimiter(
        'Дата;Опис;Сума\n01.01.2026;"Кава, чай";-10,50\n02.01.2026;"Хліб, молоко";-20,00\n',
      ),
    ).toBe(";");
  });

  it("decodes UTF-8 with and without BOM, UTF-16 and Windows-1251", () => {
    expect(decodeCsv(Buffer.from("﻿Дата,Сума"))).toBe("Дата,Сума");
    expect(decodeCsv(Buffer.from("Дата,Сума"))).toBe("Дата,Сума");

    expect(
      decodeCsv(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Дата", "utf16le")])),
    ).toBe("Дата");

    expect(decodeCsv(Buffer.from([0xc4, 0xe0, 0xf2, 0xe0]))).toBe("Дата");
  });

  it("fails a file with too many rows", () => {
    expect(() => readCsv(Buffer.from("a\n".repeat(100_001)))).toThrowError(/more than/);
  });
});

describe("XLSX reader", () => {
  it("reads shared and inline strings, numbers and empty cells, keeping row numbers", () => {
    const bytes = buildXlsx([
      ["Title"],
      [],
      ["a", { inline: "b & c" }, 3.5, null, "e"],
      [null, null, null, null, "z"],
    ]);

    const grid = readXlsx(bytes);

    expect(grid[0]).toEqual(["Title"]);
    expect(grid[1] ?? []).toEqual([]);
    expect(grid[2]).toEqual(["a", "b & c", 3.5, null, "e"]);
    expect(grid[3]).toEqual([null, null, null, null, "z"]);
    expect(grid).toHaveLength(4);
  });

  it("keeps line breaks and surrounding spaces of a cell", () => {
    expect(
      readXlsx(buildXlsx([[{ inline: "Покупка: АТБ\n Код авторизации: 123456" }]]))[0]?.[0],
    ).toBe("Покупка: АТБ\n Код авторизации: 123456");
  });

  it("skips hidden sheets", () => {
    expect(readXlsx(buildXlsx([["real"]], { hiddenFirstSheet: true }))[0]?.[0]).toBe("real");
  });

  it("recognises an XLSX by content", () => {
    expect(detectFile(buildXlsx([["a"]]))).toBe("xlsx");
  });

  it("refuses a ZIP that is not a workbook", () => {
    const notWorkbook = zipOf({ "hello.txt": "hi" });

    expect(detectFile(notWorkbook)).toBe("binary");
    expect(() => readXlsx(notWorkbook)).toThrowError(StatementFileError);
  });

  it("refuses garbage and truncated files", () => {
    expect(() => readXlsx(Buffer.from("PK\u0003\u0004 not really a zip"))).toThrowError(
      StatementFileError,
    );

    expect(() => readXlsx(buildXlsx([["a"]]).subarray(0, 100))).toThrowError(StatementFileError);
  });

  it("refuses a workbook with an XML entity declaration", () => {
    const evil = zipOf(
      workbookParts('<!DOCTYPE x [<!ENTITY a "aaaa">]><worksheet><sheetData/></worksheet>'),
    );

    expect(() => readXlsx(evil)).toThrowError(/unsafe/);
  });

  it("decodes XML entities and ignores phonetic runs", () => {
    const sheet =
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">' +
      '<c r="A1" t="inlineStr"><is><t>a&amp;b &#1044; &#x41;</t></is></c>' +
      '<c r="B1" t="inlineStr"><is><r><t>rich </t></r><r><t>text</t></r><rPh><t>ignored</t></rPh></is></c>' +
      '<c r="C1" t="b"><v>1</v></c><c r="D1" t="e"><v>#DIV/0!</v></c><c r="E1" t="str"><v>formula</v></c>' +
      "</row></sheetData></worksheet>";

    expect(readXlsx(zipOf(workbookParts(sheet)))[0]).toEqual([
      "a&b Д A",
      "rich text",
      true,
      null,
      "formula",
    ]);
  });

  it("reads a sheet whose tags carry a namespace prefix", () => {
    const sheet =
      '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="2">' +
      '<x:c r="B2"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>';

    expect(readXlsx(zipOf(workbookParts(sheet)))[1]).toEqual([null, 7]);
  });

  it("does not inflate a part beyond its declared size (zip bomb guard)", () => {
    const big = Buffer.alloc(5_000_000, 0x20);
    const packed = deflateRawSync(big);

    const lying = zipWithRaw("xl/workbook.xml", packed, 10);

    expect(() => openZip(lying).read("xl/workbook.xml")).toThrowError(StatementFileError);
  });
});

describe("file type detection", () => {
  it("tells apart PDF, legacy XLS, text and binary content", () => {
    expect(detectFile(Buffer.from("%PDF-1.7 ..."))).toBe("pdf");
    expect(detectFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe("xls");
    expect(detectFile(Buffer.from("Дата,Сума\n"))).toBe("csv");
    expect(detectFile(Buffer.from([1, 2, 0, 3, 4]))).toBe("binary");
    expect(detectFile(Buffer.from("PK\u0003\u0004 renamed"))).toBe("binary");
  });
});

function workbookParts(sheet: string): Record<string, string> {
  return {
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml":
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
  };
}

function zipOf(files: Record<string, string>): Buffer {
  const entries = Object.entries(files);

  const locals: Buffer[] = [];
  const directory: Buffer[] = [];

  let offset = 0;

  for (const [name, content] of entries) {
    const data = Buffer.from(content);
    const nameBytes = Buffer.from(name);

    const local = Buffer.alloc(30);

    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);

    const entry = Buffer.alloc(46);

    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);

    locals.push(local, nameBytes, data);
    directory.push(entry, nameBytes);

    offset += 30 + nameBytes.length + data.length;
  }

  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);

  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, central, end]);
}

function zipWithRaw(name: string, packed: Buffer, declaredSize: number): Buffer {
  const nameBytes = Buffer.from(name);

  const local = Buffer.alloc(30);

  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(declaredSize, 22);
  local.writeUInt16LE(nameBytes.length, 26);

  const entry = Buffer.alloc(46);

  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(declaredSize, 24);
  entry.writeUInt16LE(nameBytes.length, 28);

  const end = Buffer.alloc(22);

  const offset = 30 + nameBytes.length + packed.length;

  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + nameBytes.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([local, nameBytes, packed, entry, nameBytes, end]);
}

describe("hostile XLSX files", () => {
  const sheetOf = (body: string) =>
    zipOf(workbookParts(`<worksheet><sheetData>${body}</sheetData></worksheet>`));

  // Megabytes of opening tags that are never closed took the regular expressions minutes.
  it.each([
    ["rows", "<row>"],
    ["cells", '<row r="1"><c r="A1">'],
    ["rows with attributes", '<row r="1" '],
  ])("rejects unclosed %s quickly", async (_name, tag) => {
    const hostile = sheetOf(tag.repeat(200_000));
    const started = Date.now();

    await expect(readXlsxIsolated(hostile)).rejects.toThrowError(StatementFileError);

    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("reads an ordinary workbook on its own thread", async () => {
    await expect(readXlsxIsolated(buildXlsx([["a", 1]]))).resolves.toEqual([["a", 1]]);
  });

  it("passes the reason of a refusal back from the thread", async () => {
    await expect(readXlsxIsolated(Buffer.from("PK not a zip"))).rejects.toMatchObject({
      code: "invalid_xlsx",
    });
  });

  it("gives up on a file that takes too long", async () => {
    await expect(readXlsxIsolated(buildXlsx([["a"]]), 1)).rejects.toThrowError(/too long/);
  });
});
