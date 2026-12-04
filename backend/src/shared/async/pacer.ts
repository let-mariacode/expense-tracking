import { setImmediate as nextTurn } from "node:timers/promises";

/** How long synchronous work may run before other requests get a turn. */
const SLICE_MS = 10;

/**
 * For long synchronous loops. Call it between items: once a time slice is used
 * up it returns a promise that resolves after the event loop has had a turn,
 * otherwise undefined, so most items cost no await at all.
 */
export function createPacer(sliceMs: number = SLICE_MS) {
  let sliceStart = performance.now();

  async function rest(): Promise<void> {
    await nextTurn();

    sliceStart = performance.now();
  }

  return (): Promise<void> | undefined =>
    performance.now() - sliceStart < sliceMs ? undefined : rest();
}

/** Runs `work` for every item in order, giving the event loop a turn between time slices. */
export async function forEachPaced<T>(
  items: Iterable<T>,
  work: (item: T) => void,
  pace = createPacer(),
): Promise<void> {
  for (const item of items) {
    work(item);

    const pause = pace();

    if (pause) await pause;
  }
}
