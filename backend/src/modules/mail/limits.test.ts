import { describe, expect, it, vi } from "vitest";

import { createLimitedMailer, type SendCounter } from "./limits.js";
import { createFakeMailer } from "./mailer.js";

function memoryCounter(): SendCounter {
  const counts = new Map<string, number>();

  return {
    async add(key) {
      const count = (counts.get(key) ?? 0) + 1;

      counts.set(key, count);

      return count;
    },
  };
}

const letter = (to: string) => ({ to, subject: "Code", text: "123456" });

describe("limited mailer", () => {
  it("drops the eleventh letter of a day to one address, and no other", async () => {
    const inner = createFakeMailer();
    const mailer = createLimitedMailer(inner, memoryCounter(), { warn: vi.fn<() => void>() });

    for (let n = 0; n < 11; n += 1) await mailer.send(letter("alice@example.com"));

    await mailer.send(letter("bob@example.com"));

    expect(inner.sent).toHaveLength(11);
    expect(inner.sent.at(-1)?.to).toBe("bob@example.com");
  });

  it("warns once when the day reaches eighty letters", async () => {
    const warn = vi.fn<() => void>();
    const mailer = createLimitedMailer(createFakeMailer(), memoryCounter(), { warn });

    for (let n = 0; n < 85; n += 1) await mailer.send(letter(`user${n}@example.com`));

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
