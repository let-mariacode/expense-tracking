import fastifyJwt from "@fastify/jwt";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

import { unauthorized } from "../../shared/errors/app-error.js";
import type { AuthConfig } from "../config/env.js";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate(request: FastifyRequest): Promise<void>;
    signAccessToken(userId: string): string;
  }

  interface FastifyRequest {
    userId: string;
  }
}

export const authenticationPlugin = fp(
  async (app: FastifyInstance, opts: { config: AuthConfig }) => {
    await app.register(fastifyJwt, {
      secret: opts.config.jwtAccessSecret,
      sign: { algorithm: "HS256", expiresIn: `${opts.config.accessTokenTtlSeconds}s` },
      verify: { algorithms: ["HS256"] },
    });

    app.decorateRequest("userId", "");

    app.decorate("signAccessToken", (userId: string) => app.jwt.sign({ sub: userId }));

    app.decorate("authenticate", async (request: FastifyRequest) => {
      try {
        const payload = await request.jwtVerify<{ sub?: unknown }>();

        if (typeof payload.sub !== "string" || payload.sub.length === 0) throw unauthorized();

        request.userId = payload.sub;
      } catch {
        throw unauthorized("Invalid or expired access token");
      }
    });
  },
  { name: "authentication" },
);
