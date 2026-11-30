import fastifyJwt from "@fastify/jwt";
import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import type { AuthConfig } from "../config/env.js";
import { unauthorized } from "../../shared/errors/app-error.js";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    /** preHandler that rejects requests without a valid access token. */
    authenticate(request: FastifyRequest): Promise<void>;
    signAccessToken(userId: string): string;
  }

  interface FastifyRequest {
    /** Set by `authenticate`. The only source of the caller identity. */
    userId: string;
  }
}

export const authenticationPlugin = fp(
  async (app: FastifyInstance, opts: { config: AuthConfig }) => {
    await app.register(fastifyJwt, {
      secret: opts.config.jwtAccessSecret,
      // A string with an explicit unit: a bare number here is read as seconds
      // by @fastify/jwt, unlike fast-jwt's own millisecond convention.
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
