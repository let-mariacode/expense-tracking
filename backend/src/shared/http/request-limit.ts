import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../errors/app-error.js";

export interface RequestWindow {
  max: number;
  seconds: number;
}

/** A code can be asked for once a minute and three times an hour. */
export const CODE_REQUESTS: readonly RequestWindow[] = [
  { max: 1, seconds: 60 },
  { max: 3, seconds: 60 * 60 },
];

/** Limits on costly requests, by whatever `key` names: an address or an account. */
export function createRequestLimit(
  app: FastifyInstance,
  name: string,
  windows: readonly RequestWindow[],
  key: (request: FastifyRequest) => string,
) {
  const limits = windows.map(({ max, seconds }) =>
    app.createRateLimit({
      max,
      timeWindow: seconds * 1000,
      keyGenerator: (request: FastifyRequest) => `${name}:${seconds}:${key(request)}`,
    }),
  );

  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    for (const limit of limits) {
      const result = await limit(request);

      if (!result.isAllowed && result.isExceeded) {
        reply.header("retry-after", result.ttlInSeconds);

        throw new AppError(429, "rate_limited", "Too many attempts, try again later");
      }
    }
  };
}
