import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import type { AuthConfig } from "../../app/config/env.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { clearRefreshCookie } from "../auth/refresh-cookie.js";

import {
  changeEmailBodySchema,
  deleteAccountBodySchema,
  resendVerificationBodySchema,
  toUserResponse,
  updateMeBodySchema,
  userResponseSchema,
} from "./users.schemas.js";
import type { UsersService } from "./users.service.js";

const VERIFICATION_LETTERS_PER_HOUR = 3;

export const usersRoutes: FastifyPluginAsyncZod<{
  usersService: UsersService;
  config: AuthConfig;
}> = async (app, { usersService, config }) => {
  app.addHook("onRequest", app.authenticate);

  const sensitive = config.rateLimit
    ? {
        config: {
          rateLimit: {
            max: config.rateLimit.max,
            timeWindow: config.rateLimit.windowSeconds * 1000,
          },
        },
      }
    : {};

  app.get(
    "/users/me",
    {
      schema: {
        tags: ["users"],
        summary: "Get the current user profile",
        security: [{ bearerAuth: [] }],
        response: { 200: userResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) => toUserResponse(await usersService.getProfile(request.userId)),
  );

  app.patch(
    "/users/me",
    {
      schema: {
        tags: ["users"],
        summary: "Update the current user profile",
        security: [{ bearerAuth: [] }],
        body: updateMeBodySchema,
        response: { 200: userResponseSchema, 400: errorResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) =>
      toUserResponse(
        await usersService.updateProfile(request.userId, {
          ...(request.body.base_currency === undefined
            ? {}
            : { baseCurrency: request.body.base_currency }),
          ...(request.body.timezone === undefined ? {} : { timezone: request.body.timezone }),
          ...(request.body.ai_suggestions === undefined
            ? {}
            : { aiSuggestions: request.body.ai_suggestions }),
          ...(request.body.name === undefined ? {} : { name: request.body.name }),
        }),
      ),
  );

  app.post(
    "/users/me/email",
    {
      ...sensitive,
      schema: {
        tags: ["users"],
        summary: "Change the login e-mail",
        description:
          "Needs the current password. When the server can send mail, the change takes effect " +
          "once the link sent to the new address is opened (`pending_email` until then), and the " +
          "old address is told. Sessions stay signed in.",
        security: [{ bearerAuth: [] }],
        body: changeEmailBodySchema,
        response: {
          200: userResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) =>
      toUserResponse(
        await usersService.changeEmail(request.userId, {
          email: request.body.email,
          currentPassword: request.body.current_password,
          language: request.body.language,
        }),
      ),
  );

  app.post(
    "/users/me/email/verification",
    {
      // Each call sends a letter, and the free plan has a hundred a day.
      ...(config.rateLimit
        ? {
            config: {
              rateLimit: {
                max: VERIFICATION_LETTERS_PER_HOUR,
                timeWindow: 60 * 60 * 1000,
                hook: "preHandler" as const,
                keyGenerator: (request: FastifyRequest) => `verify-email:${request.userId}`,
              },
            },
          }
        : {}),
      schema: {
        tags: ["users"],
        summary: "Send the verification letter again",
        security: [{ bearerAuth: [] }],
        body: resendVerificationBodySchema,
        response: {
          202: z.null(),
          401: errorResponseSchema,
          429: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await usersService.resendVerification(request.userId, request.body.language);

      return reply.status(202).send(null);
    },
  );

  app.get(
    "/users/me/export",
    {
      ...sensitive,
      schema: {
        tags: ["users"],
        summary: "Download all of the user's data as JSON",
        description:
          "Profile, wallets, categories, transactions, splits, audit log, merchant rules, imports and Monobank accounts. Never includes the password hash, tokens or the bank token.",
        security: [{ bearerAuth: [] }],
        response: { 200: z.string().describe("JSON document"), 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const data = await usersService.exportData(request.userId);

      const day = data.exported_at.slice(0, 10);

      return reply
        .header("content-type", "application/json; charset=utf-8")
        .header("content-disposition", `attachment; filename="expense-tracking-export-${day}.json"`)
        .header("cache-control", "no-store")
        .send(JSON.stringify(data));
    },
  );

  app.delete(
    "/users/me",
    {
      ...sensitive,
      schema: {
        tags: ["users"],
        summary: "Delete the account and all of its data",
        description:
          "Needs the current password. Ends every session and disconnects Monobank at once. " +
          "The data is kept for 30 days: logging in during that time restores the account, " +
          "after it everything is erased for good.",
        security: [{ bearerAuth: [] }],
        body: deleteAccountBodySchema,
        response: {
          204: z.null(),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await usersService.deleteAccount(request.userId, {
        currentPassword: request.body.current_password,
      });

      request.log.info({ userId: request.userId }, "Account deleted");

      clearRefreshCookie(reply, config);

      return reply.status(204).send(null);
    },
  );
};
