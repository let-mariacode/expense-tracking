/** The same, with a separate line for each key. A line is forgotten once it is empty. */
export function createKeyedTurns(maxQueued: number, full: () => Error) {
  const lines = new Map<string, { inTurn: ReturnType<typeof createTurns>; users: number }>();

  return async function inTurnOf<T>(key: string, work: () => Promise<T>): Promise<T> {
    const line = lines.get(key) ?? { inTurn: createTurns(maxQueued, full), users: 0 };

    lines.set(key, line);
    line.users += 1;

    try {
      return await line.inTurn(work);
    } finally {
      line.users -= 1;

      if (line.users === 0) lines.delete(key);
    }
  };
}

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
