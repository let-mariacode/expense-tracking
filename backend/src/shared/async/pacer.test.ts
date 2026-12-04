import { describe, expect, it } from "vitest";
import { createPacer, forEachPaced } from "./pacer.js";

describe("pacing long loops", () => {
  it("asks for no pause while the time slice lasts", () => {
    expect(createPacer(60_000)()).toBeUndefined();
  });

  it("handles every item once, in order, and lets other work run in between", async () => {
    const seen: (number | string)[] = [];

    setImmediate(() => seen.push("other work"));

    // A zero slice pauses after every item.
    await forEachPaced([1, 2, 3], (item) => seen.push(item), createPacer(0));

    expect(seen).toEqual([1, "other work", 2, 3]);
  });

  it("passes an error of the work on", async () => {
    const failing = forEachPaced([1], () => {
      throw new Error("broken item");
    });

    await expect(failing).rejects.toThrow("broken item");
  });
});
