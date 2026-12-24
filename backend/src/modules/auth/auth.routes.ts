import { createHash } from "node:crypto";

import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import type { AuthConfig } from "../../app/config/env.js";
import { AppError } from "../../shared/errors/app-error.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import type { EnqueueMail } from "../mail/queue.js";
import { toUserResponse } from "../users/users.schemas.js";

import {
  authResponseSchema,
  changePasswordBodySchema,
  loginBodySchema,
  passwordResetBodySchema,
  passwordResetConfirmBodySchema,
  registerBodySchema,
  toTokensResponse,
  verifyEmailBodySchema,
} from "./auth.schemas.js";
import type { AuthService } from "./auth.service.js";
import { EMAIL_CHANGED_MAIL_JOB, VERIFICATION_MAIL_JOB } from "./email-verification.job.js";
import { PASSWORD_RESET_MAIL_JOB } from "./password-reset.job.js";
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from "./refresh-cookie.js";

const LOGIN_EMAIL_WINDOW_MS = 15 * 60 * 1000;

const RESET_LETTERS_PER_HOUR = 3;

const REFRESH_COOKIE_NOTE =
  "Sets the refresh token as an HttpOnly, SameSite=Strict cookie scoped to /api/v1/auth.";

export const authRoutes: FastifyPluginAsyncZod<{
  authService: AuthService;
  config: AuthConfig;
  /** Absent when the application cannot send mail. */
  enqueueMail?: EnqueueMail | undefined;
}> = async (app, { authService, config, enqueueMail }) => {
  const rateLimit = config.rateLimit
    ? { max: config.rateLimit.max, timeWindow: config.rateLimit.windowSeconds * 1000 }
    : false;

  const routeConfig = rateLimit ? { rateLimit } : {};

  const refreshConfig =
    rateLimit && config.rateLimit
      ? { rateLimit: { ...rateLimit, max: config.rateLimit.refreshMax ?? config.rateLimit.max } }
      : {};

  // A second limit on login, by account: it holds when the attacker changes addresses.
  // Only failures count, because a successful login gives its attempt back.
  const loginByEmail =
    config.rateLimit &&
    app.createRateLimit({
      max: config.rateLimit.max,
      timeWindow: LOGIN_EMAIL_WINDOW_MS,
      keyGenerator: (request: FastifyRequest) => {
        const { email } = request.body as { email: string };

        return `login-email:${createHash("sha256").update(email).digest("hex")}`;
      },
    });

  // Counted for any address, registered or not, so the answer says nothing about it.
  const resetByEmail =
    config.rateLimit &&
    app.createRateLimit({
      max: RESET_LETTERS_PER_HOUR,
      timeWindow: 60 * 60 * 1000,
      keyGenerator: (request: FastifyRequest) => {
        const { email } = request.body as { email: string };

        return `reset-email:${createHash("sha256").update(email).digest("hex")}`;
      },
    });

  app.get(
    "/auth/password-reset",
    {
      schema: {
        tags: ["auth"],
        summary: "Whether a password reset letter can be sent at all",
        response: { 200: z.object({ available: z.boolean() }) },
      },
    },
    async () => ({ available: enqueueMail !== undefined }),
  );

  app.post(
    "/auth/password-reset",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Ask for a letter with a link to set a new password",
        description:
          "Answers the same whether the address is registered or not. The link works for 30 " +
          "minutes and once.",
        body: passwordResetBodySchema,
        response: {
          202: z.null(),
          400: errorResponseSchema,
          429: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      if (!enqueueMail) {
        throw new AppError(503, "mail_unavailable", "This server cannot send mail");
      }

      if (resetByEmail) {
        const limit = await resetByEmail(request);

        if (!limit.isAllowed && limit.isExceeded) {
          reply.header("retry-after", limit.ttlInSeconds);

          throw new AppError(429, "rate_limited", "Too many attempts, try again later");
        }
      }

      await enqueueMail(PASSWORD_RESET_MAIL_JOB, request.body);

      return reply.status(202).send(null);
    },
  );

  app.post(
    "/auth/password-reset/confirm",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Set a new password with the token of a reset letter",
        description: "Ends every session of the account; sign in with the new password.",
        body: passwordResetConfirmBodySchema,
        response: { 204: z.null(), 400: errorResponseSchema, 429: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await authService.resetPassword({
        token: request.body.token,
        newPassword: request.body.new_password,
      });

      return reply.status(204).send(null);
    },
  );

  app.post(
    "/auth/verify-email",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Confirm an address with the token of a verification letter",
        description: "When the letter was for a new address, the account now uses it.",
        body: verifyEmailBodySchema,
        response: {
          204: z.null(),
          400: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const changed = await authService.verifyEmail(request.body.token);

      if (changed) {
        await enqueueMail?.(EMAIL_CHANGED_MAIL_JOB, {
          to: changed.oldEmail,
          newEmail: changed.newEmail,
          language: request.body.language,
        }).catch((err: unknown) => request.log.error({ err }, "Change notice not queued"));
      }

      return reply.status(204).send(null);
    },
  );

  app.post(
    "/auth/register",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Create an account",
        description: REFRESH_COOKIE_NOTE,
        body: registerBodySchema,
        response: { 201: authResponseSchema, 400: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { user, tokens } = await authService.register({
        email: request.body.email,
        password: request.body.password,
        baseCurrency: request.body.base_currency,
      });

      // The account exists by now: a letter that cannot be queued can be asked for again.
      await enqueueMail?.(VERIFICATION_MAIL_JOB, {
        userId: user.id,
        email: user.email,
        language: request.body.language,
      }).catch((err: unknown) => request.log.error({ err }, "Verification letter not queued"));

      setRefreshCookie(reply, config, tokens);

      return reply
        .status(201)
        .send({ user: toUserResponse(user), tokens: toTokensResponse(tokens) });
    },
  );

  app.post(
    "/auth/login",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Log in with email and password",
        description: REFRESH_COOKIE_NOTE,
        body: loginBodySchema,
        response: {
          200: authResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      if (loginByEmail) {
        const limit = await loginByEmail(request);

        if (!limit.isAllowed && limit.isExceeded) {
          reply.header("retry-after", limit.ttlInSeconds);

          throw new AppError(429, "rate_limited", "Too many attempts, try again later");
        }
      }

      const { user, tokens } = await authService.login(request.body);

      if (loginByEmail) await loginByEmail(request, { refund: true });

      setRefreshCookie(reply, config, tokens);

      return { user: toUserResponse(user), tokens: toTokensResponse(tokens) };
    },
  );

  app.post(
    "/auth/refresh",
    {
      config: refreshConfig,
      schema: {
        tags: ["auth"],
        summary: "Rotate the refresh-token cookie and get a new access token",
        description: `Reads the refresh_token cookie; send no body. ${REFRESH_COOKIE_NOTE}`,
        response: {
          200: z.object({ tokens: authResponseSchema.shape.tokens }),
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const refreshToken = readRefreshCookie(request);

      try {
        if (!refreshToken) {
          throw new AppError(401, "invalid_refresh_token", "Refresh token is missing");
        }

        const tokens = await authService.refresh(refreshToken);

        setRefreshCookie(reply, config, tokens);

        return { tokens: toTokensResponse(tokens) };
      } catch (err) {
        if (err instanceof AppError && err.statusCode === 401) clearRefreshCookie(reply, config);

        throw err;
      }
    },
  );

  app.post(
    "/auth/logout",
    {
      config: routeConfig,
      schema: {
        tags: ["auth"],
        summary: "Revoke the refresh-token cookie and every token rotated from the same login",
        description: "Reads the refresh_token cookie; send no body. Always clears the cookie.",
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const refreshToken = readRefreshCookie(request);

      if (refreshToken) await authService.logout(refreshToken);

      clearRefreshCookie(reply, config);

      return reply.status(204).send(null);
    },
  );

  app.post(
    "/auth/change-password",
    {
      config: routeConfig,
      onRequest: app.authenticate,
      schema: {
        tags: ["auth"],
        summary: "Change the password and end every other session",
        description: `Revokes all refresh tokens of the user and starts a new session on this device. ${REFRESH_COOKIE_NOTE}`,
        security: [{ bearerAuth: [] }],
        body: changePasswordBodySchema,
        response: {
          200: z.object({ tokens: authResponseSchema.shape.tokens }),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const tokens = await authService.changePassword(request.userId, {
        currentPassword: request.body.current_password,
        newPassword: request.body.new_password,
      });

      setRefreshCookie(reply, config, tokens);

      return { tokens: toTokensResponse(tokens) };
    },
  );

  app.post(
    "/auth/logout-all",
    {
      config: routeConfig,
      onRequest: app.authenticate,
      schema: {
        tags: ["auth"],
        summary: "Sign out on every device",
        description: "Revokes every refresh token of the user and clears the cookie.",
        security: [{ bearerAuth: [] }],
        response: { 204: z.null(), 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await authService.logoutEverywhere(request.userId);

      clearRefreshCookie(reply, config);

      return reply.status(204).send(null);
    },
  );
};
