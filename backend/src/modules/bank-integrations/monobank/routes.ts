import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { AppError, notFound } from "../../../shared/errors/app-error.js";
import { errorResponseSchema } from "../../../shared/errors/error-response.js";

import { statementItemSchema } from "./client.js";
import { MAX_HISTORY_MONTHS, type MonobankService } from "./service.js";

const historyMonths = z
  .number()
  .int()
  .min(0)
  .max(MAX_HISTORY_MONTHS)
  .default(0)
  .describe("Months of history before the connection; 0 keeps only what follows it");

const accountSchema = z.object({
  wallet_id: z.uuid(),
  wallet_name: z.string(),
  currency: z.string(),
  kind: z.enum(["regular", "jar"]).describe("jar: a Monobank savings jar kept as its own wallet"),
  masked_pan: z.string().nullable(),
  bank_balance: z.string().describe("As Monobank reports it, credit limit included"),
  credit_limit: z.string(),
  bank_balance_at: z.iso.datetime(),
  history_from: z.iso.datetime(),
  last_synced_at: z.iso.datetime().nullable(),
  syncing: z.boolean(),
  loading_history: z.boolean(),
  history_progress: z
    .object({
      total_requests: z.number().int().min(1),
      done_requests: z.number().int().min(0),
      remaining_requests: z.number().int().min(1),
    })
    .nullable()
    .describe(
      "Progress of loading older history in statement requests (one 31-day window each, one request a minute); null when not loading",
    ),
  archived: z.boolean(),
  error_code: z.string().nullable(),
});

const statusSchema = z.object({
  available: z.boolean(),
  connected: z.boolean(),
  status: z.enum(["active", "invalid_token"]).nullable(),
  webhook_registered: z.boolean(),
  webhook_state: z
    .enum(["ok", "repaired", "repair_failed"])
    .nullable()
    .describe("What the last check of the webhook found; null before the first check"),
  webhook_checked_at: z.iso.datetime().nullable(),
  next_statement_at: z.iso
    .datetime()
    .nullable()
    .describe("Earliest moment of the next statement request to Monobank"),
  statement_interval_seconds: z.number().int().nullable(),
  accounts: z.array(accountSchema),
});

const connectResponseSchema = statusSchema.extend({
  skipped_accounts: z.array(
    z.object({ currency_code: z.number().int(), masked_pan: z.string().nullable() }),
  ),
});

const connectBodySchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[\x21-\x7e]+$/),
    history_months: historyMonths,
  })
  .strict();

const syncBodySchema = z
  .object({
    history_months: historyMonths,
    from: z.iso
      .datetime({ offset: true })
      .optional()
      .describe("Read the statements again from this moment"),
    to: z.iso.datetime({ offset: true }).optional().describe("End of the period; now by default"),
  })
  .strict()
  .refine((body) => body.from !== undefined || body.to === undefined, {
    path: ["from"],
    message: "Required with to",
  });

const unavailable = () =>
  new AppError(503, "integration_unavailable", "Monobank is not configured on this server");

export const monobankRoutes: FastifyPluginAsyncZod<{
  service: MonobankService | undefined;
  rateLimited: boolean;
}> = async (app, { service, rateLimited }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["integrations"], security: [{ bearerAuth: [] }] };
  const config = rateLimited ? { rateLimit: { max: 5, timeWindow: 60_000 } } : {};

  const errors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
    429: errorResponseSchema,
    502: errorResponseSchema,
    503: errorResponseSchema,
  };

  const required = (): MonobankService => {
    if (!service) throw unavailable();

    return service;
  };

  app.get(
    "/integrations/monobank",
    {
      schema: {
        ...common,
        summary: "State of the Monobank connection",
        response: { 200: statusSchema, 401: errorResponseSchema },
      },
    },
    async (request) =>
      service
        ? service.status(request.userId)
        : {
            available: false,
            connected: false,
            status: null,
            webhook_registered: false,
            webhook_state: null,
            webhook_checked_at: null,
            next_statement_at: null,
            statement_interval_seconds: null,
            accounts: [],
          },
  );

  app.post(
    "/integrations/monobank",
    {
      config,
      schema: {
        ...common,
        summary: "Connect Monobank with a personal token",
        body: connectBodySchema,
        response: { 201: connectResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const result = await required().connect(
        request.userId,
        request.body.token,
        request.body.history_months,
      );

      return reply.status(201).send(result);
    },
  );

  app.post(
    "/integrations/monobank/sync",
    {
      config,
      schema: {
        ...common,
        summary: "Synchronize now, in the background",
        body: syncBodySchema,
        response: { 202: statusSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { history_months: months, from, to } = request.body;

      const result = await required().requestSync(
        request.userId,
        months,
        from ? { from: new Date(from), to: to ? new Date(to) : new Date() } : undefined,
      );

      return reply.status(202).send(result);
    },
  );

  app.delete(
    "/integrations/monobank",
    {
      schema: {
        ...common,
        summary: "Disconnect: delete the token; wallets and transactions stay",
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await required().disconnect(request.userId);

      return reply.status(204).send(null);
    },
  );
};

const eventSchema = z.object({
  type: z.string(),
  data: z.unknown(),
});

const statementEventSchema = z.object({
  account: z.string().min(1).max(128),
  statementItem: statementItemSchema,
});

export const monobankWebhookRoutes: FastifyPluginAsyncZod<{
  service: MonobankService | undefined;
}> = async (app, { service }) => {
  const params = z.object({ secret: z.string().min(1).max(100) });

  const options = { logLevel: "warn" as const };

  const find = async (secret: string) => {
    const integration = await service?.findByWebhookSecret(secret);

    if (!integration) throw notFound("not_found", "Route not found");

    return integration;
  };

  app.get(
    "/webhooks/monobank/:secret",
    { ...options, schema: { hide: true, params } },
    async (request, reply) => {
      await find(request.params.secret);

      return reply.status(200).send();
    },
  );

  app.post(
    "/webhooks/monobank/:secret",
    { ...options, bodyLimit: 64 * 1024, schema: { hide: true, params, body: eventSchema } },
    async (request, reply) => {
      const integration = await find(request.params.secret);

      if (request.body.type === "StatementItem") {
        const event = statementEventSchema.safeParse(request.body.data);

        if (!event.success) {
          throw new AppError(400, "validation_error", "Request validation failed");
        }

        await service?.receive(integration.userId, event.data.account, event.data.statementItem);
      }

      return reply.status(200).send();
    },
  );
};
