/**
 * Runs the given work in the order it arrives, one piece at a time. With `maxQueued` pieces
 * already running or waiting, `full` says what to throw instead of queueing another.
 */
export function createTurns(maxQueued: number, full: () => Error) {
  let last: Promise<unknown> = Promise.resolve();
  let queued = 0;

  return async function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (queued >= maxQueued) throw full();

    queued += 1;

    const run = last.then(work);

    // A failed piece must not fail the ones behind it.
    last = run.catch(() => undefined);

    try {
      return await run;
    } finally {
      queued -= 1;
    }
  };
}
