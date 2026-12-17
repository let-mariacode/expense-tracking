import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  CATEGORY_KINDS,
  type MerchantRuleRow,
} from "../../infrastructure/database/schema/index.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import {
  toTransactionResponse,
  transactionResponseSchema,
} from "../transactions/transactions.schemas.js";

import type { CategorizationService } from "./service.js";

const ruleSchema = z.object({
  id: z.uuid(),
  merchant_key: z.string(),
  kind: z.enum(CATEGORY_KINDS),
  category_id: z.uuid(),
});

const toRule = (rule: MerchantRuleRow) => ({
  id: rule.id,
  merchant_key: rule.merchantKey,
  kind: rule.kind,
  category_id: rule.categoryId,
});

const instant = z.iso.datetime({ offset: true });

export const categorizationRoutes: FastifyPluginAsyncZod<{
  service: CategorizationService;
}> = async (app, { service }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["categorization"], security: [{ bearerAuth: [] }] };

  const errors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
  };

  const params = z.object({ id: z.uuid() });

  app.get(
    "/merchant-rules",
    {
      schema: {
        ...common,
        summary: "The user's merchant rules",
        response: { 200: z.object({ rules: z.array(ruleSchema) }), 401: errorResponseSchema },
      },
    },
    async (request) => ({ rules: (await service.listRules(request.userId)).map(toRule) }),
  );

  app.post(
    "/merchant-rules",
    {
      schema: {
        ...common,
        summary: "Create a merchant rule from a merchant name and a category",
        description:
          "The rule is stored under the first word of the name and applied to the merchant's " +
          "transactions that were not categorized by hand.",
        body: z.object({
          merchant: z.string().trim().min(1).max(100),
          category_id: z.uuid(),
        }),
        response: {
          201: z.object({ rule: ruleSchema, updated_count: z.number().int() }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { rule, updated } = await service.createRuleByName(
        request.userId,
        request.body.merchant,
        request.body.category_id,
      );

      return reply.status(201).send({ rule: toRule(rule), updated_count: updated });
    },
  );

  app.delete(
    "/merchant-rules/:id",
    {
      schema: {
        ...common,
        summary: "Delete a merchant rule (transactions keep their categories)",
        params,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await service.deleteRule(request.userId, request.params.id);

      return reply.status(204).send(null);
    },
  );

  app.put(
    "/transactions/:id/merchant-rule",
    {
      schema: {
        ...common,
        summary: "Always use this transaction's category for its merchant",
        params,
        response: {
          200: z.object({ rule: ruleSchema, updated_count: z.number().int() }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { rule, updated } = await service.createRule(request.userId, request.params.id);

      return { rule: toRule(rule), updated_count: updated };
    },
  );

  app.post(
    "/transactions/:id/reclassify",
    {
      schema: {
        ...common,
        summary: "Categorize one transaction again, dropping a manual choice",
        params,
        response: { 200: transactionResponseSchema, ...errors },
      },
    },
    async (request) =>
      toTransactionResponse(await service.reclassify(request.userId, request.params.id)),
  );

  app.post(
    "/transactions/reclassify",
    {
      schema: {
        ...common,
        summary: "Categorize a selection again; manual choices are kept",
        body: z
          .object({
            wallet_id: z.uuid().optional(),
            from: instant.optional().describe("Inclusive"),
            to: instant.optional().describe("Exclusive"),
          })
          .strict(),
        response: { 200: z.object({ updated_count: z.number().int() }), ...errors },
      },
    },
    async (request) => {
      const { wallet_id: walletId, from, to } = request.body;

      const { updated } = await service.reclassifyMany(request.userId, {
        walletId,
        from: from ? new Date(from) : undefined,
        to: to ? new Date(to) : undefined,
      });

      return { updated_count: updated };
    },
  );
};
