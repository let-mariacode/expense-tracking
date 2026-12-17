import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { errorResponseSchema } from "../../shared/errors/error-response.js";

import type { SplitsService } from "./splits.service.js";
import {
  replaceSplitsBodySchema,
  splitPartResponseSchema,
  toSplitPartResponse,
  toTransactionResponse,
  transactionResponseSchema,
} from "./transactions.schemas.js";

export const splitsRoutes: FastifyPluginAsyncZod<{ splitsService: SplitsService }> = async (
  app,
  { splitsService },
) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["transactions"], security: [{ bearerAuth: [] }] };

  const params = z.object({ id: z.uuid() });

  const errors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
  };

  app.get(
    "/transactions/:id/splits",
    {
      schema: {
        ...common,
        summary: "The parts of a split transaction",
        description: "An empty list when the transaction is not split.",
        params,
        response: {
          200: z.object({ splits: z.array(splitPartResponseSchema) }),
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { currency, parts } = await splitsService.list(request.userId, request.params.id);

      return { splits: parts.map((part) => toSplitPartResponse(part, currency)) };
    },
  );

  app.put(
    "/transactions/:id/splits",
    {
      schema: {
        ...common,
        summary: "Split a purchase into parts, or replace its parts",
        description:
          "The parts have the sign of the transaction, are in its settlement currency and " +
          "must add up to its settlement amount exactly: whatever the user does not assign " +
          "elsewhere is sent as a part in the original category. The transaction itself is " +
          "not changed, and analytics count the parts instead of it. A transfer cannot be split. " +
          "Repeating the same request changes nothing.",
        params,
        body: replaceSplitsBodySchema,
        response: { 200: transactionResponseSchema, ...errors },
      },
    },
    async (request) => {
      const { transaction, splits } = await splitsService.replace(
        request.userId,
        request.params.id,
        request.body.splits.map((part) => ({
          amount: part.amount,
          categoryId: part.category_id,
          note: part.note,
        })),
      );

      return toTransactionResponse(transaction, splits);
    },
  );

  app.delete(
    "/transactions/:id/splits",
    {
      schema: {
        ...common,
        summary: "Remove the split: the purchase counts as one again",
        params,
        response: { 204: z.null(), 401: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await splitsService.remove(request.userId, request.params.id);

      return reply.status(204).send(null);
    },
  );
};
