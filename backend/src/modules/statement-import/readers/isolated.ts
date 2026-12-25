import { Worker } from "node:worker_threads";

import { StatementFileError } from "../types.js";

export type ReaderReply<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

// Sources run through tsx in development and tests, compiled files in production.
const fromSources = import.meta.url.endsWith(".ts");

const MEMORY_CHECK_MS = 25;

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
  /**
   * How far the memory of the process may grow while the file is read. It covers what `heapMb`
   * does not: the buffers a reader unpacks into live outside the JavaScript heap.
   */
  growthMb?: number | undefined;
  /** The error code of a file that cannot be read within the limits. */
  invalidCode: string;
}): Promise<T> {
  const { bytes, timeoutMs, heapMb, growthMb, invalidCode } = options;

  const url = new URL(`./${options.worker}.${fromSources ? "ts" : "js"}`, import.meta.url);

  return new Promise((resolve, reject) => {
    const worker = new Worker(url, {
      workerData: bytes,
      execArgv: fromSources ? ["--import", "tsx"] : [],
      resourceLimits: { maxOldGenerationSizeMb: heapMb },
    });

    let done = false;

    const tooLarge = () => new StatementFileError(invalidCode, "The file is too large to read");

    const startRss = process.memoryUsage.rss();

    // Watched from this thread: the reading one cannot answer while it unpacks.
    const watch =
      growthMb === undefined
        ? undefined
        : setInterval(() => {
            if (process.memoryUsage.rss() - startRss > growthMb * 1024 * 1024) {
              finish(() => reject(tooLarge()));
            }
          }, MEMORY_CHECK_MS);

    const timer = setTimeout(() => {
      finish(() => reject(new StatementFileError(invalidCode, "The file takes too long to read")));
    }, timeoutMs);

    function finish(settle: () => void): void {
      if (done) return;

      done = true;
      clearTimeout(timer);
      clearInterval(watch);
      void worker.terminate();
      settle();
    }

    worker.once("message", (reply: ReaderReply<T>) => {
      finish(() =>
        reply.ok ? resolve(reply.value) : reject(new StatementFileError(reply.code, reply.message)),
      );
    });

    worker.once("error", (err: Error & { code?: string }) => {
      finish(() => reject(err.code === "ERR_WORKER_OUT_OF_MEMORY" ? tooLarge() : err));
    });

    worker.once("exit", (code) => {
      finish(() => reject(new Error(`The file reader stopped with code ${code}`)));
    });
  });
}
