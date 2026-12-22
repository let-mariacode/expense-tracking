import { SaxesParser, type SaxesTagPlain } from "saxes";

import { StatementFileError, type Cell, type Grid } from "../types.js";

import { MAX_CELLS, MAX_COLUMNS, MAX_ROWS, MAX_SHARED_STRINGS, MAX_XML_DEPTH } from "./limits.js";
import { openZip, type Zip } from "./zip.js";

const bad = (message: string) => new StatementFileError("invalid_xlsx", message);

const tooManyRows = () =>
  new StatementFileError("too_many_rows", `The file has more than ${MAX_ROWS} rows`);

interface XmlHandlers {
  open?(name: string, attributes: Record<string, string>): void;
  text?(text: string): void;
  close?(name: string): void;
}

const localName = (name: string) => name.slice(name.indexOf(":") + 1);

/** Streams one part of the workbook through a strict XML parser; element names lose their prefix. */
function parseXml(zip: Zip, part: string, handlers: XmlHandlers): boolean {
  const bytes = zip.read(part);

  if (!bytes) return false;

  const parser = new SaxesParser({ xmlns: false });

  let depth = 0;

  // A DTD is how entity bombs are built, and no workbook needs one.
  parser.on("doctype", () => {
    throw bad("The file has an unsafe XML declaration");
  });

  parser.on("error", () => {
    throw bad("The file has damaged XML");
  });

  parser.on("opentag", (tag: SaxesTagPlain) => {
    if (++depth > MAX_XML_DEPTH) throw bad("The file has damaged XML");

    handlers.open?.(localName(tag.name), tag.attributes);
  });

  parser.on("closetag", (tag: SaxesTagPlain) => {
    depth -= 1;

    handlers.close?.(localName(tag.name));
  });

  parser.on("text", (text) => handlers.text?.(text));
  parser.on("cdata", (text) => handlers.text?.(text));

  parser.write(bytes.toString("utf8")).close();

  return true;
}

/** Collects the text of <t> elements, leaving out the phonetic hints of <rPh>. */
function createTextCollector() {
  let value = "";
  let inText = false;
  let phonetic = 0;

  return {
    open(name: string) {
      if (name === "rPh") phonetic += 1;
      else if (name === "t" && phonetic === 0) inText = true;
    },

    close(name: string) {
      if (name === "rPh") phonetic -= 1;
      else if (name === "t") inText = false;
    },

    text(text: string) {
      if (inText) value += text;
    },

    take(): string {
      const taken = value;

      value = "";

      return taken;
    },
  };
}

function sharedStrings(zip: Zip): string[] {
  const items: string[] = [];
  const collector = createTextCollector();

  parseXml(zip, "xl/sharedStrings.xml", {
    open: collector.open,
    text: collector.text,

    close(name) {
      collector.close(name);

      if (name !== "si") return;

      if (items.length >= MAX_SHARED_STRINGS) throw bad("The file has too many text values");

      items.push(collector.take());
    },
  });

  return items;
}

function firstSheetPart(zip: Zip): string {
  const relationships = new Map<string, string>();

  parseXml(zip, "xl/_rels/workbook.xml.rels", {
    open(name, { Id: id, Target: target }) {
      if (name === "Relationship" && id && target) relationships.set(id, target);
    },
  });

  let part: string | undefined;

  const found = parseXml(zip, "xl/workbook.xml", {
    open(name, attributes) {
      if (part !== undefined || name !== "sheet") return;

      if (attributes.state === "hidden" || attributes.state === "veryHidden") return;

      const id = Object.entries(attributes).find(([key]) => localName(key) === "id")?.[1];

      const target = id ? relationships.get(id) : undefined;

      if (!target) return;

      part = target.startsWith("/")
        ? target.replace(/^\/+/, "")
        : `xl/${target.replace(/^\.\//, "")}`;
    },
  });

  if (!found) throw bad("The file is not an XLSX workbook");

  if (part === undefined) throw bad("The workbook has no visible sheet");

  return part;
}

function columnIndex(reference: string): number | undefined {
  const letters = /^([A-Z]+)\d*$/.exec(reference)?.[1];

  if (!letters) return undefined;

  let index = 0;

  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);

  return index - 1;
}

function cellValue(type: string, text: string, strings: string[]): Cell {
  if (type === "s") return strings[Number(text)] ?? null;

  if (type === "str" || type === "d") return text;

  if (type === "b") return text === "1";

  if (type === "e") return null;

  const number = Number(text);

  return text.trim() !== "" && Number.isFinite(number) ? number : null;
}

function readSheet(zip: Zip, part: string, strings: string[]): Grid {
  const grid: Grid = [];
  const collector = createTextCollector();

  let cells: Cell[] | undefined;
  let rowIndex = 0;
  let nextRow = 0;
  let nextColumn = 0;
  let cellCount = 0;

  let cell: { column: number; type: string; value: string | undefined } | undefined;
  let inValue = false;
  let inInline = false;

  const found = parseXml(zip, part, {
    open(name, attributes) {
      if (name === "row") {
        const declared = Number(attributes.r);

        rowIndex = Number.isInteger(declared) && declared >= 1 ? declared - 1 : nextRow;
        nextRow = rowIndex + 1;
        nextColumn = 0;

        if (rowIndex >= MAX_ROWS) throw tooManyRows();

        cells = [];
      } else if (name === "c" && cells) {
        const column = columnIndex(attributes.r ?? "") ?? nextColumn;

        nextColumn = column + 1;
        cell = { column, type: attributes.t ?? "n", value: undefined };
      } else if (name === "v" && cell) {
        inValue = true;
        cell.value = "";
      } else if (name === "is" && cell) {
        inInline = true;
      } else if (inInline) {
        collector.open(name);
      }
    },

    text(text) {
      if (inValue && cell) cell.value += text;
      else if (inInline) collector.text(text);
    },

    close(name) {
      if (name === "v") {
        inValue = false;
      } else if (name === "is") {
        inInline = false;
      } else if (name === "c" && cell && cells) {
        const inline = collector.take();
        const { column, type, value } = cell;

        cell = undefined;

        if (column >= MAX_COLUMNS) return;

        cellCount += Math.max(1, column + 1 - cells.length);

        if (cellCount > MAX_CELLS) throw bad("The sheet has too many cells");

        while (cells.length < column) cells.push(null);

        cells[column] =
          type === "inlineStr"
            ? inline
            : value === undefined
              ? null
              : cellValue(type, value, strings);
      } else if (name === "row" && cells) {
        while (grid.length < rowIndex) grid.push([]);

        grid[rowIndex] = cells;
        cells = undefined;
      } else if (inInline) {
        collector.close(name);
      }
    },
  });

  if (!found) throw bad("The sheet is missing from the workbook");

  return grid;
}

export function looksLikeXlsx(bytes: Uint8Array): boolean {
  try {
    const zip = openZip(bytes);

    return zip.has("[Content_Types].xml") && zip.has("xl/workbook.xml");
  } catch {
    return false;
  }
}

/** Parses on the calling thread. Uploaded files go through `readXlsxIsolated`. */
export function readXlsx(bytes: Uint8Array): Grid {
  const zip = openZip(bytes);

  if (!zip.has("xl/workbook.xml")) throw bad("The file is not an XLSX workbook");

  const strings = sharedStrings(zip);

  return readSheet(zip, firstSheetPart(zip), strings);
}
