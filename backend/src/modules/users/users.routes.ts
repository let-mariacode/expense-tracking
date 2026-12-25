import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import type { AuthConfig } from "../../app/config/env.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import {
  CODE_REQUESTS,
  createRequestLimit,
  type RequestWindow,
} from "../../shared/http/request-limit.js";
import { EMAIL_CHANGED_MAIL_JOB } from "../auth/auth-mail.jobs.js";
import { clearRefreshCookie } from "../auth/refresh-cookie.js";
import type { EnqueueMail } from "../mail/queue.js";

import {
  changeEmailBodySchema,
  confirmEmailBodySchema,
  deleteAccountBodySchema,
  resendVerificationBodySchema,
  toUserResponse,
  updateMeBodySchema,
  userResponseSchema,
} from "./users.schemas.js";
import type { UsersService } from "./users.service.js";

/** Each change of address sends a letter wherever the user says, so it is rationed. */
const EMAIL_CHANGES: readonly RequestWindow[] = [
  { max: 3, seconds: 60 * 60 },
  { max: 10, seconds: 24 * 60 * 60 },
];

export const usersRoutes: FastifyPluginAsyncZod<{
  usersService: UsersService;
  config: AuthConfig;
  /** Absent when the application cannot send mail. */
  enqueueMail?: EnqueueMail | undefined;
}> = async (app, { usersService, config, enqueueMail }) => {
  app.addHook("onRequest", app.authenticate);

  const byAccount = (request: FastifyRequest) => request.userId;

  const emailChanges =
    config.rateLimit && createRequestLimit(app, "email-change", EMAIL_CHANGES, byAccount);

  const verifyLetters =
    config.rateLimit && createRequestLimit(app, "verify-code", CODE_REQUESTS, byAccount);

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
          "once the code sent to the new address is confirmed (`pending_email` until then), and " +
          "the old address is told. An address another account has is not refused then: its " +
          "owner is written to instead. Sessions stay signed in.",
        security: [{ bearerAuth: [] }],
        body: changeEmailBodySchema,
        response: {
          200: userResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      if (emailChanges) await emailChanges(request, reply);

      return toUserResponse(
        await usersService.changeEmail(request.userId, {
          email: request.body.email,
          currentPassword: request.body.current_password,
          language: request.body.language,
        }),
      );
    },
  );

  app.delete(
    "/users/me/email/pending",
    {
      schema: {
        tags: ["users"],
        summary: "Cancel a change of e-mail that waits for its code",
        security: [{ bearerAuth: [] }],
        response: { 200: userResponseSchema, 401: errorResponseSchema },
      },
    },
    async (request) => toUserResponse(await usersService.cancelEmailChange(request.userId)),
  );

  app.post(
    "/users/me/email/verification",
    {
      schema: {
        tags: ["users"],
        summary: "Send a confirmation code to the address that waits for one",
        security: [{ bearerAuth: [] }],
        body: resendVerificationBodySchema,
        response: {
          202: z.undefined(),
          401: errorResponseSchema,
          429: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      if (verifyLetters) await verifyLetters(request, reply);

      await usersService.resendVerification(request.userId, request.body.language);

      return reply.status(202).send();
    },
  );

  app.post(
    "/users/me/email/verification/confirm",
    {
      ...sensitive,
      schema: {
        tags: ["users"],
        summary: "Confirm an address with the code of a letter",
        description: "When the code was sent to a new address, the account now uses it.",
        security: [{ bearerAuth: [] }],
        body: confirmEmailBodySchema,
        response: {
          200: userResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { user, previousEmail } = await usersService.confirmEmail(
        request.userId,
        request.body.code,
      );

      if (previousEmail) {
        await enqueueMail?.(EMAIL_CHANGED_MAIL_JOB, {
          to: previousEmail,
          newEmail: user.email,
          language: request.body.language,
        }).catch((err: unknown) => request.log.error({ err }, "Change notice not queued"));
      }

      return toUserResponse(user);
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
