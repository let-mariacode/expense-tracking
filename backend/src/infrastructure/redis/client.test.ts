import { describe, expect, it, vi } from "vitest";
import { closeRedis, pingRedis, type RedisClient } from "./client.js";

/** Only the members pingRedis and closeRedis use. */
function fakeRedis(
  overrides: Partial<Record<"ping" | "quit" | "disconnect", unknown>> & {
    status?: string;
  },
): RedisClient {
  return {
    status: "ready",
    disconnect: vi.fn<() => void>(),
    ...overrides,
  } as unknown as RedisClient;
}

const never = () => new Promise<never>(() => {});

describe("pingRedis", () => {
  it("is true when Redis answers PONG", async () => {
    expect(await pingRedis(fakeRedis({ ping: async () => "PONG" }))).toBe(true);
  });

  it("is false when the command fails", async () => {
    const redis = fakeRedis({ ping: async () => Promise.reject(new Error("ECONNREFUSED")) });

    expect(await pingRedis(redis)).toBe(false);
  });

  it("is false when Redis does not answer in time", async () => {
    expect(await pingRedis(fakeRedis({ ping: never }), 10)).toBe(false);
  });
});

describe("closeRedis", () => {
  it("quits gracefully when Redis answers", async () => {
    const redis = fakeRedis({ quit: vi.fn<() => Promise<string>>(async () => "OK") });

    await closeRedis(redis);

    expect(redis.quit).toHaveBeenCalledOnce();
    expect(redis.disconnect).not.toHaveBeenCalled();
  });

  it("drops the socket when QUIT hangs", async () => {
    const redis = fakeRedis({ quit: vi.fn<() => Promise<string>>(never) });

    await closeRedis(redis, 10);

    expect(redis.disconnect).toHaveBeenCalledOnce();
  });

  it("drops the socket when QUIT fails", async () => {
    const redis = fakeRedis({
      quit: vi.fn<() => Promise<string>>(async () => Promise.reject(new Error("closed"))),
    });

    await closeRedis(redis);

    expect(redis.disconnect).toHaveBeenCalledOnce();
  });

  it("does nothing for a connection that already ended", async () => {
    const redis = fakeRedis({ status: "end", quit: vi.fn<() => Promise<string>>() });

    await closeRedis(redis);

    expect(redis.quit).not.toHaveBeenCalled();
  });
});
