import { Worker } from "node:worker_threads";

import { StatementFileError } from "../types.js";

export type ReaderReply<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

const fromSources = import.meta.url.endsWith(".ts");

const MEMORY_CHECK_MS = 25;

export function readOnThread<T>(options: {
  worker: string;
  bytes: Uint8Array;
  timeoutMs: number;
  heapMb: number;
  growthMb?: number | undefined;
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
