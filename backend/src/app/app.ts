import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Database } from "../infrastructure/database/client.js";
import { createAuthService } from "../modules/auth/auth.service.js";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { createUsersService } from "../modules/users/users.service.js";
import { usersRoutes } from "../modules/users/users.routes.js";
import type { AuthConfig } from "./config/env.js";
import { authenticationPlugin } from "./plugins/authentication.js";
import { registerErrorHandler } from "./plugins/error-handler.js";

export interface AppDependencies {
  db: Database;
  auth: AuthConfig;
}

export async function buildApp(
  deps: AppDependencies,
  options: FastifyServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify(options).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandler(app);

  await app.register(swagger, {
    openapi: {
      info: { title: "Expense Tracking API", version: "0.1.0" },
      components: {
        securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  // Unsigned cookies: the refresh token is an opaque random value checked against the database.
  await app.register(cookie);

  // Limits apply only to routes that opt in through `config.rateLimit`.
  await app.register(rateLimit, { global: false });
  await app.register(authenticationPlugin, { config: deps.auth });

  app.get("/health", { schema: { hide: true } }, async () => ({ status: "ok" }));

  const authService = createAuthService({
    db: deps.db,
    config: deps.auth,
    signAccessToken: (userId) => app.signAccessToken(userId),
  });

  const usersService = createUsersService({ db: deps.db });

  await app.register(
    async (api) => {
      await api.register(authRoutes, { authService, config: deps.auth });
      await api.register(usersRoutes, { usersService });
    },
    { prefix: "/api/v1" },
  );

  return app;
}
