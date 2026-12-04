import { inflateRawSync } from "node:zlib";
import { StatementFileError } from "../types.js";
import { MAX_XLSX_ENTRIES, MAX_XLSX_PART_BYTES, MAX_XLSX_TOTAL_BYTES } from "./limits.js";

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  headerOffset: number;
}

const bad = (message: string) => new StatementFileError("invalid_xlsx", message);

/**
 * A minimal reader for the ZIP container of an XLSX file, on node:zlib. It
 * reads the central directory, and inflates only the parts asked for, never
 * beyond a size limit, so a zip bomb cannot exhaust memory. ZIP64, encryption
 * and multi-disk archives are refused.
 */
export function openZip(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // End of central directory record: in the last 64 KB + 22 bytes.
  let end = -1;

  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 22 - 65_535); index--) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      end = index;

      break;
    }
  }

  if (end < 0) throw bad("Not a valid ZIP archive");

  const diskNumber = buffer.readUInt16LE(end + 4);
  const count = buffer.readUInt16LE(end + 10);
  const directorySize = buffer.readUInt32LE(end + 12);
  const directoryOffset = buffer.readUInt32LE(end + 16);

  if (diskNumber !== 0 || count === 0xffff || directoryOffset === 0xffffffff) {
    throw bad("ZIP64 and multi-disk archives are not supported");
  }

  if (count > MAX_XLSX_ENTRIES) throw bad("The archive has too many parts");

  if (directoryOffset + directorySize > buffer.length) throw bad("The ZIP directory is damaged");

  const entries = new Map<string, ZipEntry>();

  let cursor = directoryOffset;
  let total = 0;

  for (let item = 0; item < count; item++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw bad("The ZIP directory is damaged");
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const headerOffset = buffer.readUInt32LE(cursor + 42);

    if (flags & 1) throw bad("Encrypted archives are not supported");

    if (compressedSize === 0xffffffff || size === 0xffffffff) throw bad("ZIP64 is not supported");

    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength).replace(/^\/+/, "");

    total += size;

    if (total > MAX_XLSX_TOTAL_BYTES) throw bad("The archive is too large when unpacked");

    entries.set(name, { name, method, compressedSize, size, headerOffset });

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return {
    has: (name: string) => entries.has(name),

    names: () => [...entries.keys()],

    /** The unpacked bytes of a part, or undefined when the archive has no such part. */
    read(name: string): Buffer | undefined {
      const entry = entries.get(name);

      if (!entry) return undefined;

      if (entry.size > MAX_XLSX_PART_BYTES)
        throw bad(`The part ${name} is too large when unpacked`);

      const offset = entry.headerOffset;

      if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
        throw bad("The ZIP directory is damaged");
      }

      const start =
        offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
      const data = buffer.subarray(start, start + entry.compressedSize);

      if (data.length !== entry.compressedSize) throw bad("The archive is truncated");

      if (entry.method === 0) return data;

      if (entry.method !== 8) throw bad("Unsupported compression method");

      try {
        // The declared size is only a claim: the limit is enforced while inflating.
        const output = inflateRawSync(data, {
          maxOutputLength: Math.min(entry.size + 1, MAX_XLSX_PART_BYTES),
        });

        if (output.length !== entry.size) throw bad("The archive is damaged");

        return output;
      } catch (err) {
        if (err instanceof StatementFileError) throw err;

        throw bad("The archive is damaged or too large when unpacked");
      }
    },
  };
}

export type Zip = ReturnType<typeof openZip>;
