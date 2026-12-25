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

    async remove(key) {
      counts.set(key, (counts.get(key) ?? 1) - 1);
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

  it("does not count a letter that was not sent", async () => {
    const inner = createFakeMailer();

    let down = true;

    const mailer = createLimitedMailer(
      {
        async send(mail) {
          if (down) throw new Error("down");

          await inner.send(mail);
        },
      },
      memoryCounter(),
      { warn: vi.fn<() => void>() },
    );

    for (let n = 0; n < 12; n += 1) {
      await expect(mailer.send(letter("alice@example.com"))).rejects.toThrowError("down");
    }

    down = false;
    await mailer.send(letter("alice@example.com"));

    expect(inner.sent).toHaveLength(1);
  });

  it("warns once when the day reaches eighty letters", async () => {
    const warn = vi.fn<() => void>();
    const mailer = createLimitedMailer(createFakeMailer(), memoryCounter(), { warn });

    for (let n = 0; n < 85; n += 1) await mailer.send(letter(`user${n}@example.com`));

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
