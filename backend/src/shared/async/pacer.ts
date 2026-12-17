import { setImmediate as nextTurn } from "node:timers/promises";

const SLICE_MS = 10;

export function createPacer(sliceMs: number = SLICE_MS) {
  let sliceStart = performance.now();

  async function rest(): Promise<void> {
    await nextTurn();

    sliceStart = performance.now();
  }

  return (): Promise<void> | undefined =>
    performance.now() - sliceStart < sliceMs ? undefined : rest();
}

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
