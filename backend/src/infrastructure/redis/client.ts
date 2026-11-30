import { Redis } from "ioredis";
import type { Logger } from "pino";

export type RedisClient = Redis;

/**
 * Redis client for request-path work (rate limiting, caches). Commands fail
 * fast when Redis is unreachable instead of queueing: one retry, a short
 * connect timeout. BullMQ opens its own connections with the settings it
 * needs (see infrastructure/jobs).
 */
export function createRedisClient(
  url: string,
  options: { connectionName: string; logger: Logger },
): RedisClient {
  const client = new Redis(url, {
    connectionName: options.connectionName,
    connectTimeout: 2_000,
    maxRetriesPerRequest: 1,
    // Reconnect forever, backing off to at most 5 seconds between attempts.
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });

  // Without a listener ioredis prints errors to stderr. The URL may hold a
  // password, so only the error message is logged.
  client.on("error", (err: Error) => {
    options.logger.warn({ err: { message: err.message } }, "Redis connection error");
  });

  return client;
}

/** True when Redis answers PING within the timeout. Never throws. */
export async function pingRedis(client: RedisClient, timeoutMs = 1_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;

  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });

  try {
    const ping = client.ping().then(
      (reply) => reply === "PONG",
      () => false,
    );

    return await Promise.race([ping, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Graceful shutdown: QUIT lets pending replies arrive first. If Redis does
 * not answer within the timeout, the socket is closed instead.
 */
export async function closeRedis(client: RedisClient, timeoutMs = 2_000): Promise<void> {
  if (client.status === "end") return;

  let timer: NodeJS.Timeout | undefined;

  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });

  try {
    const result = await Promise.race([client.quit().catch(() => "failed" as const), timeout]);

    if (result !== "OK") client.disconnect();
  } finally {
    clearTimeout(timer);
  }
}
