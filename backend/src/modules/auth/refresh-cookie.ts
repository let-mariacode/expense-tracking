import type { CookieSerializeOptions } from "@fastify/cookie";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuthConfig } from "../../app/config/env.js";
import type { IssuedTokens } from "./auth.service.js";

export const REFRESH_COOKIE_NAME = "refresh_token";

/**
 * The cookie is only sent to the auth routes that need it. HttpOnly keeps it
 * away from scripts (XSS); SameSite=Strict stops browsers sending it on
 * cross-site requests (CSRF). See docs/auth.md.
 */
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

function baseOptions(config: AuthConfig): CookieSerializeOptions {
  return {
    httpOnly: true,
    secure: config.refreshCookieSecure,
    sameSite: "strict",
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshCookie(reply: FastifyReply, config: AuthConfig, tokens: IssuedTokens) {
  reply.setCookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...baseOptions(config),
    expires: tokens.refreshTokenExpiresAt,
  });
}

export function clearRefreshCookie(reply: FastifyReply, config: AuthConfig) {
  reply.clearCookie(REFRESH_COOKIE_NAME, baseOptions(config));
}

export function readRefreshCookie(request: FastifyRequest): string | undefined {
  const value = request.cookies[REFRESH_COOKIE_NAME];

  // Bound the input before hashing; real tokens are 43 characters.
  return value && value.length <= 256 ? value : undefined;
}
