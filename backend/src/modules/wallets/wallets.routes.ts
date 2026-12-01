import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import {
  createWalletBodySchema,
  listWalletsQuerySchema,
  toWalletResponse,
  updateWalletBodySchema,
  walletResponseSchema,
} from "./wallets.schemas.js";
import type { WalletsService } from "./wallets.service.js";

export const walletsRoutes: FastifyPluginAsyncZod<{ walletsService: WalletsService }> = async (
  app,
  { walletsService },
) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["wallets"], security: [{ bearerAuth: [] }] };

  app.get(
    "/wallets",
    {
      schema: {
        ...common,
        summary: "List wallets with their balances",
        querystring: listWalletsQuerySchema,
        response: {
          200: z.object({ wallets: z.array(walletResponseSchema) }),
          401: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const wallets = await walletsService.list(
        request.userId,
        request.query.include_archived === "true",
      );

      return { wallets: wallets.map(toWalletResponse) };
    },
  );

  app.post(
    "/wallets",
    {
      schema: {
        ...common,
        summary: "Create a wallet",
        body: createWalletBodySchema,
        response: { 201: walletResponseSchema, 400: errorResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { initial_balance, ...rest } = request.body;

      const wallet = await walletsService.create(request.userId, {
        ...rest,
        initialBalance: initial_balance,
      });

      return reply.status(201).send(toWalletResponse(wallet));
    },
  );

  app.patch(
    "/wallets/:id",
    {
      schema: {
        ...common,
        summary: "Edit, archive or restore a wallet",
        params: z.object({ id: z.uuid() }),
        body: updateWalletBodySchema,
        response: {
          200: walletResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { initial_balance, ...rest } = request.body;

      const wallet = await walletsService.update(request.userId, request.params.id, {
        ...rest,
        initialBalance: initial_balance,
      });

      return toWalletResponse(wallet);
    },
  );
};
