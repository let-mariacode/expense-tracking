import { Worker } from "node:worker_threads";

import { StatementFileError, type Grid } from "../types.js";

import { XLSX_PARSE_TIMEOUT_MS, XLSX_WORKER_HEAP_MB } from "./limits.js";

export type XlsxWorkerReply =
  | { ok: true; grid: Grid }
  | { ok: false; code: string; message: string };

// Sources run through tsx in development and tests, compiled files in production.
const fromSources = import.meta.url.endsWith(".ts");

const WORKER = new URL(fromSources ? "./xlsx.worker.ts" : "./xlsx.worker.js", import.meta.url);

/**
 * Parses an uploaded workbook on its own thread, with a time and a memory limit: a hostile file
 * can fail its import, but cannot hold up the other jobs.
 */
export function readXlsxIsolated(
  bytes: Uint8Array,
  timeoutMs: number = XLSX_PARSE_TIMEOUT_MS,
): Promise<Grid> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, {
      workerData: bytes,
      execArgv: fromSources ? ["--import", "tsx"] : [],
      resourceLimits: { maxOldGenerationSizeMb: XLSX_WORKER_HEAP_MB },
    });

    const timer = setTimeout(() => {
      finish(() =>
        reject(new StatementFileError("invalid_xlsx", "The file takes too long to read")),
      );
    }, timeoutMs);

    let done = false;

    function finish(settle: () => void): void {
      if (done) return;

      done = true;
      clearTimeout(timer);
      void worker.terminate();
      settle();
    }

    worker.once("message", (reply: XlsxWorkerReply) => {
      finish(() =>
        reply.ok ? resolve(reply.grid) : reject(new StatementFileError(reply.code, reply.message)),
      );
    });

    worker.once("error", (err: Error & { code?: string }) => {
      finish(() =>
        reject(
          err.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? new StatementFileError("invalid_xlsx", "The file is too large to read")
            : err,
        ),
      );
    });

    worker.once("exit", (code) => {
      finish(() => reject(new Error(`The XLSX reader stopped with code ${code}`)));
    });
  });
}
