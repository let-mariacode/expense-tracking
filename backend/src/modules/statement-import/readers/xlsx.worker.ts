import { parentPort, workerData } from "node:worker_threads";

import { StatementFileError } from "../types.js";

import type { XlsxWorkerReply } from "./xlsx.isolated.js";
import { readXlsx } from "./xlsx.reader.js";

function reply(): XlsxWorkerReply {
  try {
    return { ok: true, grid: readXlsx(workerData as Uint8Array) };
  } catch (err) {
    if (err instanceof StatementFileError) {
      return { ok: false, code: err.code, message: err.message };
    }

    return { ok: false, code: "invalid_xlsx", message: "The file could not be read" };
  }
}

parentPort?.postMessage(reply());
