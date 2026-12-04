import { looksLikeXlsx } from "./xlsx.reader.js";

export type DetectedFile = "xlsx" | "csv" | "pdf" | "xls" | "binary";

/**
 * What a file really is, from its bytes. The file name and the type sent by
 * the client are not trusted.
 */
export function detectFile(bytes: Uint8Array): DetectedFile {
  const head = Buffer.from(bytes.subarray(0, 8));

  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";

  if (head.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) return "xls";

  if (head.subarray(0, 2).toString("latin1") === "PK")
    return looksLikeXlsx(bytes) ? "xlsx" : "binary";

  const utf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);

  // Text has no NUL bytes (UTF-16 with a BOM is the exception).
  if (!utf16 && bytes.subarray(0, 8192).includes(0)) return "binary";

  return "csv";
}
