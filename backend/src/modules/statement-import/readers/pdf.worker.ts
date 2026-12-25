import { parentPort, workerData } from "node:worker_threads";

import { StatementFileError, type PdfLine } from "../types.js";

import type { ReaderReply } from "./isolated.js";
import { readPdf } from "./pdf.reader.js";

async function reply(): Promise<ReaderReply<PdfLine[]>> {
  try {
    return { ok: true, value: await readPdf(workerData as Uint8Array) };
  } catch (err) {
    if (err instanceof StatementFileError) {
      return { ok: false, code: err.code, message: err.message };
    }

    return { ok: false, code: "invalid_pdf", message: "The file is not a readable PDF" };
  }
}

parentPort?.postMessage(await reply());
