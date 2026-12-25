import { describe, expect, it } from "vitest";

import { createKeyedTurns, createTurns } from "./one-at-a-time.js";

describe("one at a time", () => {
  it("starts the next piece only when the one before it is over, failed or not", async () => {
    const inTurn = createTurns(3, () => new Error("full"));
    const order: string[] = [];

    const piece =
      (name: string, fails = false) =>
      async () => {
        order.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(`end ${name}`);

        if (fails) throw new Error(name);

        return name;
      };

    const results = await Promise.allSettled([inTurn(piece("a", true)), inTurn(piece("b"))]);

    expect(order).toEqual(["start a", "end a", "start b", "end b"]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
  });

  it("keeps one key to one place in a shared queue", async () => {
    const shared = createTurns(2, () => new Error("shared full"));
    const byKey = createKeyedTurns(3, () => new Error("key full"));
    const order: string[] = [];

    const ask = (key: string, name: string) =>
      byKey(key, () =>
        shared(async () => {
          order.push(name);
        }),
      );

    await Promise.all([ask("a", "a1"), ask("a", "a2"), ask("a", "a3"), ask("b", "b1")]);

    // The second key got in although the first one had asked three times before it.
    expect(order).toEqual(["a1", "b1", "a2", "a3"]);
  });

  it("refuses a piece when the queue is full", async () => {
    const inTurn = createTurns(1, () => new Error("full"));

    const first = inTurn(async () => "done");

    await expect(inTurn(async () => "late")).rejects.toThrowError("full");
    await expect(first).resolves.toBe("done");
  });
});
