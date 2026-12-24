import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { toHistoricalConversionResponse } from "../currencies/rates.schemas.js";
import type { RatesService } from "../currencies/rates.service.js";

import type { SplitsService } from "./splits.service.js";
import {
  listTransactionsQuerySchema,
  markTransferBodySchema,
  createTransferBodySchema,
  quickTransactionBodySchema,
  quickTransactionHeadersSchema,
  toTransactionResponse,
  transactionResponseSchema,
  transferResponseSchema,
  updateTransactionBodySchema,
} from "./transactions.schemas.js";
import type { TransactionsService } from "./transactions.service.js";

const toDate = (value: string | undefined) => (value === undefined ? undefined : new Date(value));

export const transactionsRoutes: FastifyPluginAsyncZod<{
  transactionsService: TransactionsService;
  splitsService: SplitsService;
  ratesService: RatesService;
}> = async (app, { transactionsService, splitsService, ratesService }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["transactions"], security: [{ bearerAuth: [] }] };

  const errors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    404: errorResponseSchema,
    409: errorResponseSchema,
  };

  const params = z.object({ id: z.uuid() });

  app.get(
    "/transactions",
    {
      schema: {
        ...common,
        summary: "List transactions, newest first",
        description:
          "Keyset pagination: pass next_cursor back as cursor, with the same filters. " +
          "`type` is the sign of the amount. `category_id=none` selects uncategorized.",
        querystring: listTransactionsQuerySchema,
        response: {
          200: z.object({
            transactions: z.array(transactionResponseSchema),
            next_cursor: z.string().nullable(),
          }),
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const query = request.query;

      const { rows, nextCursor } = await transactionsService.list(request.userId, {
        limit: query.limit,
        cursor: query.cursor,
        walletId: query.wallet_id,
        categoryId: query.category_id === "none" ? null : query.category_id,
        type: query.type,
        from: toDate(query.date_from),
        to: toDate(query.date_to),
        search: query.search,
        transfer: query.transfer,
        flag: query.flag,
        split: query.split,
      });

      const parts = await splitsService.forTransactions(
        request.userId,
        rows.map((row) => row.id),
      );

      const displayCurrency = query.display_currency;

      const conversions = displayCurrency
        ? await ratesService.convertAtTransactionDates(
            rows.map((row) => ({
              id: row.id,
              occurredAt: row.occurredAt,
              amount: row.settlementAmount,
              currency: row.settlementCurrency,
            })),
            displayCurrency,
          )
        : undefined;

      const jars = await transactionsService.jarWalletIds(request.userId);

      return {
        transactions: rows.map((row) => {
          const converted = conversions?.get(row.id);

          return {
            ...toTransactionResponse(row, parts.get(row.id), jars.has(row.walletId)),
            ...(converted ? { converted: toHistoricalConversionResponse(converted) } : {}),
          };
        }),
        next_cursor: nextCursor,
      };
    },
  );

  app.post(
    "/transactions/quick",
    {
      schema: {
        ...common,
        summary: "Add a transaction by hand",
        body: quickTransactionBodySchema,
        headers: quickTransactionHeadersSchema,
        response: { 201: transactionResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const body = request.body;

      const row = await transactionsService.createManual(
        request.userId,
        {
          walletId: body.wallet_id,
          amount: body.amount,
          currency: body.currency,
          settlementAmount: body.settlement_amount,
          description: body.description,
          categoryId: body.category_id,
          occurredAt: toDate(body.occurred_at),
        },
        request.headers["idempotency-key"],
      );

      return reply.status(201).send(toTransactionResponse(row));
    },
  );

  app.post(
    "/transactions/transfer",
    {
      schema: {
        ...common,
        summary: "Move money between two wallets: both rows and their link at once",
        body: createTransferBodySchema,
        headers: quickTransactionHeadersSchema,
        response: { 201: transferResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const body = request.body;

      const result = await transactionsService.createTransfer(
        request.userId,
        {
          fromWalletId: body.from_wallet_id,
          toWalletId: body.to_wallet_id,
          amount: body.amount,
          receivedAmount: body.received_amount,
          description: body.description,
          occurredAt: toDate(body.occurred_at),
        },
        request.headers["idempotency-key"],
      );

      const jars = await transactionsService.jarWalletIds(request.userId);

      const respond = (row: typeof result.transaction) =>
        toTransactionResponse(row, undefined, jars.has(row.walletId));

      return reply.status(201).send({
        transaction: respond(result.transaction),
        counterpart: respond(result.counterpart),
      });
    },
  );

  app.patch(
    "/transactions/:id",
    {
      schema: {
        ...common,
        summary:
          "Edit a transaction (imported and bank ones: category, payee name and refund link only)",
        params,
        body: updateTransactionBodySchema,
        response: { 200: transactionResponseSchema, ...errors },
      },
    },
    async (request) => {
      const body = request.body;

      const row = await transactionsService.update(request.userId, request.params.id, {
        walletId: body.wallet_id,
        amount: body.amount,
        currency: body.currency,
        settlementAmount: body.settlement_amount,
        description: body.description,
        merchantName: body.merchant_name,
        categoryId: body.category_id,
        occurredAt: toDate(body.occurred_at),
        refundOf: body.refund_of,
      });

      const parts = await splitsService.forTransactions(request.userId, [row.id]);

      const jars = await transactionsService.jarWalletIds(request.userId);

      return toTransactionResponse(row, parts.get(row.id), jars.has(row.walletId));
    },
  );

  app.delete(
    "/transactions/:id",
    {
      schema: {
        ...common,
        summary: "Delete a transaction",
        description:
          "The transaction is hidden and can be restored. Both sides of a transfer are deleted " +
          "together, and refunds of a deleted purchase lose their link to it.",
        params,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await transactionsService.delete(request.userId, request.params.id);

      return reply.status(204).send(null);
    },
  );

  app.post(
    "/transactions/:id/restore",
    {
      schema: {
        ...common,
        summary: "Restore a deleted transaction",
        description:
          "Brings back a deleted transaction, the other side of its transfer, and the refund " +
          "links that the deletion removed and that still hold. Repeating it changes nothing.",
        params,
        response: { 200: transferResponseSchema.partial({ counterpart: true }), ...errors },
      },
    },
    async (request) => {
      const { transaction, counterpart } = await transactionsService.restore(
        request.userId,
        request.params.id,
      );

      const jars = await transactionsService.jarWalletIds(request.userId);

      return {
        transaction: toTransactionResponse(transaction, [], jars.has(transaction.walletId)),
        ...(counterpart
          ? { counterpart: toTransactionResponse(counterpart, [], jars.has(counterpart.walletId)) }
          : {}),
      };
    },
  );

  app.put(
    "/transactions/:id/transfer",
    {
      schema: {
        ...common,
        summary: "Mark two transactions as the two sides of an internal transfer",
        description:
          "Both must be the user's own, in different wallets, one money out and one money in. " +
          "Transfers can be left out of analytics with exclude_transfers=true. " +
          "Repeating the same request changes nothing.",
        params,
        body: markTransferBodySchema,
        response: { 200: transferResponseSchema, ...errors },
      },
    },
    async (request) => {
      const { transaction, counterpart } = await transactionsService.markTransfer(
        request.userId,
        request.params.id,
        request.body.transfer_transaction_id,
      );

      return {
        transaction: toTransactionResponse(transaction),
        counterpart: toTransactionResponse(counterpart),
      };
    },
  );

  app.delete(
    "/transactions/:id/transfer",
    {
      schema: {
        ...common,
        summary: "Stop treating a transaction as part of a transfer",
        description: "Unlinks both sides. Does nothing when the transaction is not a transfer.",
        params,
        response: { 200: transferResponseSchema.partial({ counterpart: true }), ...errors },
      },
    },
    async (request) => {
      const { transaction, counterpart } = await transactionsService.unmarkTransfer(
        request.userId,
        request.params.id,
      );

      const jars = await transactionsService.jarWalletIds(request.userId);

      return {
        transaction: toTransactionResponse(transaction, [], jars.has(transaction.walletId)),
        ...(counterpart
          ? { counterpart: toTransactionResponse(counterpart, [], jars.has(counterpart.walletId)) }
          : {}),
      };
    },
  );
};
