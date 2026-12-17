import { Redis } from "ioredis";
import type { Logger } from "pino";

export type RedisClient = Redis;

export function createRedisClient(
  url: string,
  options: { connectionName: string; logger: Logger },
): RedisClient {
  const client = new Redis(url, {
    connectionName: options.connectionName,
    connectTimeout: 2_000,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });

  client.on("error", (err: Error) => {
    options.logger.warn({ err: { message: err.message } }, "Redis connection error");
  });

  return client;
}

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
