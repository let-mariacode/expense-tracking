import { StatementFileError, type Cell, type Grid } from "../types.js";
import { MAX_COLUMNS, MAX_ROWS } from "./limits.js";
import { openZip, type Zip } from "./zip.js";

const bad = (message: string) => new StatementFileError("invalid_xlsx", message);

/** An optional XML namespace prefix on a tag name. */
const NS = String.raw`(?:[A-Za-z_][\w.-]*:)?`;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, entity: string) => {
    if (entity.startsWith("#x"))
      return safeCodePoint(Number.parseInt(entity.slice(2), 16)) ?? whole;

    if (entity.startsWith("#")) return safeCodePoint(Number.parseInt(entity.slice(1), 10)) ?? whole;

    return ENTITIES[entity] ?? whole;
  });
}

function safeCodePoint(code: number): string | undefined {
  return Number.isInteger(code) &&
    code >= 0 &&
    code <= 0x10ffff &&
    !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code)
    : undefined;
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(String.raw`(?:^|\s)${name}\s*=\s*("([^"]*)"|'([^']*)')`).exec(tag);

  return match ? decodeXml(match[2] ?? match[3] ?? "") : undefined;
}

/** Concatenated text of the <t> elements of a string item, without phonetic hints. */
function textOf(xml: string): string {
  const withoutPhonetic = xml.replace(
    new RegExp(String.raw`<${NS}rPh\b[\s\S]*?</${NS}rPh>`, "g"),
    "",
  );

  let text = "";

  for (const match of withoutPhonetic.matchAll(
    new RegExp(String.raw`<${NS}t\b[^>]*?(?:/>|>([\s\S]*?)</${NS}t>)`, "g"),
  )) {
    text += decodeXml(match[1] ?? "");
  }

  return text;
}

function utf8(zip: Zip, name: string): string | undefined {
  const bytes = zip.read(name);

  if (!bytes) return undefined;

  const text = bytes.toString("utf8");

  // Documents with a DTD or entity declarations are never produced by spreadsheet programs.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw bad("The file has an unsafe XML declaration");

  return text;
}

function sharedStrings(zip: Zip): string[] {
  const xml = utf8(zip, "xl/sharedStrings.xml");

  if (!xml) return [];

  const items: string[] = [];

  for (const match of xml.matchAll(
    new RegExp(String.raw`<${NS}si\b[^>]*?(?:/>|>([\s\S]*?)</${NS}si>)`, "g"),
  )) {
    items.push(textOf(match[1] ?? ""));
  }

  return items;
}

/** The part name of the first visible sheet. */
function firstSheetPart(zip: Zip): string {
  const workbook = utf8(zip, "xl/workbook.xml");

  if (!workbook) throw bad("The file is not an XLSX workbook");

  const relationships = new Map<string, string>();
  const rels = utf8(zip, "xl/_rels/workbook.xml.rels") ?? "";

  for (const match of rels.matchAll(new RegExp(String.raw`<${NS}Relationship\b([^>]*?)/?>`, "g"))) {
    const id = attribute(match[1] ?? "", "Id");
    const target = attribute(match[1] ?? "", "Target");

    if (id && target) relationships.set(id, target);
  }

  for (const match of workbook.matchAll(new RegExp(String.raw`<${NS}sheet\b([^>]*?)/?>`, "g"))) {
    const tag = match[1] ?? "";
    const state = attribute(tag, "state");

    if (state === "hidden" || state === "veryHidden") continue;

    const id = attribute(tag, String.raw`(?:[A-Za-z_][\w.-]*:)?id`);
    const target = id ? relationships.get(id) : undefined;

    if (!target) continue;

    return target.startsWith("/")
      ? target.replace(/^\/+/, "")
      : `xl/${target.replace(/^\.\//, "")}`;
  }

  throw bad("The workbook has no visible sheet");
}

function columnIndex(reference: string): number | undefined {
  const letters = /^([A-Z]+)\d*$/.exec(reference)?.[1];

  if (!letters) return undefined;

  let index = 0;

  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);

  return index - 1;
}

/** True when the bytes are a ZIP archive that looks like an XLSX workbook (directory only, nothing is unpacked). */
export function looksLikeXlsx(bytes: Uint8Array): boolean {
  try {
    const zip = openZip(bytes);

    return zip.has("[Content_Types].xml") && zip.has("xl/workbook.xml");
  } catch {
    return false;
  }
}

/**
 * The first visible sheet of an XLSX workbook as a grid. Numbers stay numbers
 * (dates are Excel serials: the parsers know which columns are dates), text
 * cells come from the shared strings or inline. Row 1 of the sheet is index 0.
 */
export function readXlsx(bytes: Uint8Array): Grid {
  const zip = openZip(bytes);

  if (!zip.has("xl/workbook.xml")) throw bad("The file is not an XLSX workbook");

  const strings = sharedStrings(zip);
  const sheetName = firstSheetPart(zip);
  const sheet = utf8(zip, sheetName);

  if (!sheet) throw bad("The sheet is missing from the workbook");

  const grid: Grid = [];

  let nextRow = 0;

  for (const rowMatch of sheet.matchAll(
    new RegExp(String.raw`<${NS}row\b([^>]*?)(?:/>|>([\s\S]*?)</${NS}row>)`, "g"),
  )) {
    const declared = Number(attribute(rowMatch[1] ?? "", "r"));
    const rowIndex = Number.isInteger(declared) && declared >= 1 ? declared - 1 : nextRow;

    nextRow = rowIndex + 1;

    if (rowIndex >= MAX_ROWS)
      throw new StatementFileError("too_many_rows", `The file has more than ${MAX_ROWS} rows`);

    const cells: Cell[] = [];
    let nextColumn = 0;

    for (const cellMatch of (rowMatch[2] ?? "").matchAll(
      new RegExp(String.raw`<${NS}c\b([^>]*?)(?:/>|>([\s\S]*?)</${NS}c>)`, "g"),
    )) {
      const tag = cellMatch[1] ?? "";
      const body = cellMatch[2] ?? "";

      const column = columnIndex(attribute(tag, "r") ?? "") ?? nextColumn;

      nextColumn = column + 1;

      if (column >= MAX_COLUMNS) continue;

      const type = attribute(tag, "t") ?? "n";
      const rawValue = new RegExp(String.raw`<${NS}v\b[^>]*?>([\s\S]*?)</${NS}v>`).exec(body)?.[1];

      let value: Cell = null;

      if (type === "inlineStr") {
        value = textOf(
          new RegExp(String.raw`<${NS}is\b[^>]*?>([\s\S]*?)</${NS}is>`).exec(body)?.[1] ?? "",
        );
      } else if (rawValue !== undefined) {
        const text = decodeXml(rawValue);

        if (type === "s") value = strings[Number(text)] ?? null;
        else if (type === "str" || type === "d") value = text;
        else if (type === "b") value = text === "1";
        else if (type === "e") value = null;
        else {
          const number = Number(text);

          value = text.trim() !== "" && Number.isFinite(number) ? number : null;
        }
      }

      while (cells.length < column) cells.push(null);

      cells[column] = value;
    }

    while (grid.length < rowIndex) grid.push([]);

    grid[rowIndex] = cells;
  }

  return grid;
}
