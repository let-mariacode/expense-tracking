import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Database } from "../infrastructure/database/client.js";
import {
  getMigrationStatus,
  latestCommittedMigrationMillis,
} from "../infrastructure/database/migration-status.js";
import { pingRedis, type RedisClient } from "../infrastructure/redis/client.js";
import { analyticsRoutes } from "../modules/analytics/analytics.routes.js";
import { createAnalyticsService } from "../modules/analytics/analytics.service.js";
import { createAuthService } from "../modules/auth/auth.service.js";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { categorizationRoutes } from "../modules/categorization/routes.js";
import { createCategorizationService } from "../modules/categorization/service.js";
import { categoriesRoutes } from "../modules/categories/categories.routes.js";
import { createCategoriesService } from "../modules/categories/categories.service.js";
import type { MonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import {
  monobankRoutes,
  monobankWebhookRoutes,
} from "../modules/bank-integrations/monobank/routes.js";
import { createMonobankService } from "../modules/bank-integrations/monobank/service.js";
import { createRateCache, redisRateStore } from "../modules/currencies/rate-cache.js";
import { createRatesService } from "../modules/currencies/rates.service.js";
import { ratesRoutes } from "../modules/currencies/rates.routes.js";
import { createMonobankProvider } from "../modules/currencies/providers/monobank.provider.js";
import { createNbuProvider } from "../modules/currencies/providers/nbu.provider.js";
import type {
  CurrentRateProvider,
  HistoricalRateProvider,
} from "../modules/currencies/rates.types.js";
import { currenciesRoutes } from "../modules/currencies/currencies.routes.js";
import { importsRoutes } from "../modules/statement-import/imports.routes.js";
import {
  createImportsService,
  type EnqueueImport,
} from "../modules/statement-import/imports.service.js";
import { splitsRoutes } from "../modules/transactions/splits.routes.js";
import { createSplitsService } from "../modules/transactions/splits.service.js";
import { transactionsRoutes } from "../modules/transactions/transactions.routes.js";
import { createTransactionsService } from "../modules/transactions/transactions.service.js";
import { createUsersService } from "../modules/users/users.service.js";
import { usersRoutes } from "../modules/users/users.routes.js";
import { createWalletsService } from "../modules/wallets/wallets.service.js";
import { walletsRoutes } from "../modules/wallets/wallets.routes.js";
import type { AuthConfig } from "./config/env.js";
import { registerDocs, type DocsConfig } from "./docs.js";
import { authenticationPlugin } from "./plugins/authentication.js";
import { registerErrorHandler } from "./plugins/error-handler.js";

export interface AppDependencies {
  db: Database;
  auth: AuthConfig;
  /**
   * Optional. With Redis, rate-limit counters are shared by every API process
   * and survive restarts; without it (development, tests) they live in
   * process memory.
   */
  redis?: RedisClient | undefined;
  /** Exchange-rate sources. Tests pass fakes; by default the NBU and Monobank are called. */
  rateProviders?: { historical: HistoricalRateProvider; current: CurrentRateProvider } | undefined;
  /**
   * Hands an uploaded statement to the background worker. Without it (no Redis)
   * uploads are refused with 503: files are never parsed inside the request.
   */
  enqueueImport?: EnqueueImport | undefined;
  /** Monobank integration; without it its endpoints answer 503. */
  monobank?: MonobankSetup | undefined;
  /** Asks the worker to synchronize now. */
  enqueueMonobankSync?: (() => Promise<void>) | undefined;
  /** Asks the worker to categorize now. */
  enqueueCategorization?: (() => Promise<void>) | undefined;
  /** Who may read the API documentation. Defaults to open, so only development and tests rely on that. */
  docs?: DocsConfig | undefined;
  now?: (() => Date) | undefined;
}

/** Key prefix of the rate-limit counters in Redis. */
export const RATE_LIMIT_REDIS_NAMESPACE = "rate-limit:";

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
  await registerDocs(app, deps.docs ?? { mode: "open" });

  // Lets a person quote one id when reporting a problem, and find its log lines.
  app.addHook("onSend", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  // Unsigned cookies: the refresh token is an opaque random value checked against the database.
  await app.register(cookie);

  // Limits apply only to routes that opt in through `config.rateLimit`. With
  // Redis, a Redis error fails the request (500) instead of skipping the limit:
  // auth endpoints are never left unthrottled. See docs/phase-0-foundations.md.
  await app.register(rateLimit, {
    global: false,
    ...(deps.redis
      ? { redis: deps.redis, nameSpace: RATE_LIMIT_REDIS_NAMESPACE, skipOnError: false }
      : {}),
  });
  await app.register(authenticationPlugin, { config: deps.auth });

  // Liveness: the process is up.
  app.get("/health", { schema: { hide: true } }, async () => ({ status: "ok" }));

  const latestMigration = latestCommittedMigrationMillis();

  // Readiness: the backing services answer and the schema is migrated.
  // Reports only a status per check, never error details.
  app.get("/health/ready", { schema: { hide: true } }, async (_request, reply) => {
    const db = await getMigrationStatus(deps.db, latestMigration).then(
      (migrations) => ({ database: "ok" as const, migrations }),
      () => ({ database: "unavailable" as const, migrations: "unknown" as const }),
    );

    const redis = deps.redis
      ? (await pingRedis(deps.redis))
        ? ("ok" as const)
        : ("unavailable" as const)
      : ("not_configured" as const);

    const ready = db.database === "ok" && db.migrations !== "pending" && redis !== "unavailable";

    return reply
      .status(ready ? 200 : 503)
      .send({ status: ready ? "ok" : "unavailable", checks: { ...db, redis } });
  });

  const authService = createAuthService({
    db: deps.db,
    config: deps.auth,
    signAccessToken: (userId) => app.signAccessToken(userId),
  });

  const usersService = createUsersService({ db: deps.db, ...(deps.now ? { now: deps.now } : {}) });
  const walletsService = createWalletsService({ db: deps.db });
  const categoriesService = createCategoriesService({ db: deps.db });
  const transactionsService = createTransactionsService({ db: deps.db });
  const splitsService = createSplitsService({ db: deps.db });

  const categorizationService = createCategorizationService({
    db: deps.db,
    enqueue: deps.enqueueCategorization,
  });

  const ratesService = createRatesService({
    db: deps.db,
    historical: deps.rateProviders?.historical ?? createNbuProvider(),
    current: deps.rateProviders?.current ?? createMonobankProvider(),
    cache: createRateCache(deps.redis ? redisRateStore(deps.redis) : undefined, app.log),
    logger: app.log,
    ...(deps.now ? { now: deps.now } : {}),
  });

  const analyticsService = createAnalyticsService({ db: deps.db, ratesService });

  const importsService = createImportsService({
    db: deps.db,
    enqueue:
      deps.enqueueImport ??
      (async () => {
        throw new Error("Background processing is not configured");
      }),
  });

  const monobankService = deps.monobank
    ? createMonobankService({
        db: deps.db,
        ...deps.monobank,
        enqueueSync: deps.enqueueMonobankSync,
        logger: app.log,
        now: deps.now,
      })
    : undefined;

  await app.register(
    async (api) => {
      await api.register(authRoutes, { authService, config: deps.auth });
      await api.register(usersRoutes, { usersService, config: deps.auth });
      await api.register(currenciesRoutes);
      await api.register(ratesRoutes, { ratesService });
      await api.register(walletsRoutes, { walletsService, ratesService });
      await api.register(categoriesRoutes, { categoriesService });
      await api.register(transactionsRoutes, { transactionsService, splitsService, ratesService });
      await api.register(splitsRoutes, { splitsService });
      await api.register(categorizationRoutes, { service: categorizationService });
      await api.register(analyticsRoutes, { analyticsService });
      await api.register(importsRoutes, { importsService });
      await api.register(monobankRoutes, {
        service: monobankService,
        rateLimited: deps.auth.rateLimit !== false,
      });
      await api.register(monobankWebhookRoutes, { service: monobankService });
    },
    { prefix: "/api/v1" },
  );

  return app;
}
