import { Worker } from "node:worker_threads";

import { StatementFileError } from "../types.js";

export type ReaderReply<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

// Sources run through tsx in development and tests, compiled files in production.
const fromSources = import.meta.url.endsWith(".ts");

/**
 * Reads an uploaded file on its own thread, with a time and a memory limit: a hostile file can
 * fail its own reading, but cannot hold up requests or other jobs.
 */
export function readOnThread<T>(options: {
  /** The name of the worker module next to this one, without its extension. */
  worker: string;
  bytes: Uint8Array;
  timeoutMs: number;
  heapMb: number;
  /** The error code of a file that cannot be read within the limits. */
  invalidCode: string;
}): Promise<T> {
  const { bytes, timeoutMs, heapMb, invalidCode } = options;

  const url = new URL(`./${options.worker}.${fromSources ? "ts" : "js"}`, import.meta.url);

  return new Promise((resolve, reject) => {
    const worker = new Worker(url, {
      workerData: bytes,
      execArgv: fromSources ? ["--import", "tsx"] : [],
      resourceLimits: { maxOldGenerationSizeMb: heapMb },
    });

    let done = false;

    const timer = setTimeout(() => {
      finish(() => reject(new StatementFileError(invalidCode, "The file takes too long to read")));
    }, timeoutMs);

    function finish(settle: () => void): void {
      if (done) return;

      done = true;
      clearTimeout(timer);
      void worker.terminate();
      settle();
    }

    worker.once("message", (reply: ReaderReply<T>) => {
      finish(() =>
        reply.ok ? resolve(reply.value) : reject(new StatementFileError(reply.code, reply.message)),
      );
    });

    worker.once("error", (err: Error & { code?: string }) => {
      finish(() =>
        reject(
          err.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? new StatementFileError(invalidCode, "The file is too large to read")
            : err,
        ),
      );
    });

    worker.once("exit", (code) => {
      finish(() => reject(new Error(`The file reader stopped with code ${code}`)));
    });
  });
}
