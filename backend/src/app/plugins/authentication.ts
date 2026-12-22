import fastifyJwt from "@fastify/jwt";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

import type { Database } from "../../infrastructure/database/client.js";
import { createUsersRepository } from "../../modules/users/users.repository.js";
import { AppError, unauthorized } from "../../shared/errors/app-error.js";
import type { AuthConfig } from "../config/env.js";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; ver: number };
    user: { sub: string; ver: number };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate(request: FastifyRequest, reply?: FastifyReply): Promise<void>;
    signAccessToken(userId: string, sessionVersion: number): string;
  }

  interface FastifyRequest {
    userId: string;
  }
}

export const authenticationPlugin = fp(
  async (app: FastifyInstance, opts: { config: AuthConfig; db: Database }) => {
    const users = createUsersRepository(opts.db);

    await app.register(fastifyJwt, {
      secret: opts.config.jwtAccessSecret,
      sign: { algorithm: "HS256", expiresIn: `${opts.config.accessTokenTtlSeconds}s` },
      verify: { algorithms: ["HS256"] },
    });

    app.decorateRequest("userId", "");

    app.decorate("signAccessToken", (userId: string, sessionVersion: number) =>
      app.jwt.sign({ sub: userId, ver: sessionVersion }),
    );

    const invalid = () => unauthorized("Invalid or expired access token");

    const limit = opts.config.userRateLimit;

    const perUser = limit
      ? app.createRateLimit({
          max: limit.max,
          timeWindow: limit.windowSeconds * 1000,
          keyGenerator: (request: FastifyRequest) => `user:${request.userId}`,
        })
      : undefined;

    app.decorate("authenticate", async (request: FastifyRequest, reply?: FastifyReply) => {
      let payload: { sub?: unknown; ver?: unknown };

      try {
        payload = await request.jwtVerify<{ sub?: unknown; ver?: unknown }>();
      } catch {
        throw invalid();
      }

      if (typeof payload.sub !== "string" || payload.sub.length === 0) throw invalid();

      // A signed token is not enough: the account may be deleted or signed out since.
      const user = await users.findById(payload.sub);

      if (!user || user.deletedAt || user.sessionVersion !== payload.ver) throw invalid();

      request.userId = payload.sub;

      const state = await perUser?.(request);

      if (state && !state.isAllowed && state.isExceeded) {
        reply?.header("retry-after", state.ttlInSeconds);

        throw new AppError(429, "rate_limited", "Too many requests, try again later");
      }
    });
  },
  { name: "authentication" },
);
