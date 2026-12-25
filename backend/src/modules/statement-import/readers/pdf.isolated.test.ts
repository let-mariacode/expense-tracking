import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { buildPdf } from "../../../test/pdf-writer.js";

import { readPdfIsolated } from "./pdf.isolated.js";
import { assertInflatedSize } from "./pdf.reader.js";

const packed = (size: number) =>
  Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n"),
    deflateSync(Buffer.alloc(size, 32)),
    Buffer.from("\nendstream\nendobj\n"),
  ]);

describe("reading a PDF on its own thread", () => {
  it("stops a file that takes too long", async () => {
    await expect(readPdfIsolated(buildPdf([[]]), 1)).rejects.toThrowError(/too long/);
  });

  it("relays why a file cannot be read", async () => {
    await expect(readPdfIsolated(Buffer.from("%PDF-1.4\nnonsense"))).rejects.toMatchObject({
      code: "invalid_pdf",
    });
  });

  it("stops a reading that grows the process too much", async () => {
    await expect(readPdfIsolated(buildPdf([[]]), 20_000, -1024)).rejects.toThrowError(/too large/);
  });

  it("counts every layer of a stream packed twice", () => {
    const twice = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter [/FlateDecode /FlateDecode] >>\nstream\n"),
      deflateSync(deflateSync(Buffer.alloc(2_000_000, 32))),
      Buffer.from("\nendstream\nendobj\n"),
    ]);

    expect(() => assertInflatedSize(twice, 1_000_000)).toThrowError(/too much/);
  });

  it("refuses streams that unpack to more than the limit", () => {
    expect(() => assertInflatedSize(packed(2_000_000), 1_000_000)).toThrowError(/too much/);
    expect(() => assertInflatedSize(packed(500_000), 1_000_000)).not.toThrow();
  });
});
