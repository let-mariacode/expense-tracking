import { randomUUID } from "node:crypto";
import type { AuthConfig } from "../../app/config/env.js";
import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { createUsersRepository } from "../users/users.repository.js";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "./password.js";
import { generateRefreshToken, hashRefreshToken } from "./refresh-token.js";
import { createRefreshTokensRepository } from "./refresh-tokens.repository.js";

export interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface AuthResult {
  user: UserRow;
  tokens: IssuedTokens;
}

/** Signs a short-lived access token for a user id. Provided by the JWT plugin. */
export type AccessTokenSigner = (userId: string) => string;

const DAY_MS = 24 * 60 * 60 * 1000;

const invalidCredentials = () =>
  new AppError(401, "invalid_credentials", "Invalid email or password");

const invalidRefreshToken = () =>
  new AppError(401, "invalid_refresh_token", "Refresh token is invalid or expired");

export function createAuthService(deps: {
  db: Database;
  config: AuthConfig;
  signAccessToken: AccessTokenSigner;
  now?: () => Date;
}) {
  const { db, config, signAccessToken } = deps;
  const now = deps.now ?? (() => new Date());

  async function issueTokens(
    tx: Database,
    userId: string,
    familyId: string = randomUUID(),
  ): Promise<IssuedTokens> {
    const refreshToken = generateRefreshToken();

    // Whole seconds, so the database, the cookie Expires attribute (second
    // precision) and the response body all carry the same instant.
    const expiresMs = now().getTime() + config.refreshTokenTtlDays * DAY_MS;
    const refreshTokenExpiresAt = new Date(Math.floor(expiresMs / 1000) * 1000);

    await createRefreshTokensRepository(tx).insert({
      userId,
      familyId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
    });

    return {
      accessToken: signAccessToken(userId),
      accessTokenExpiresIn: config.accessTokenTtlSeconds,
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  return {
    /** Email must already be normalised (trimmed, lowercased). */
    async register(input: {
      email: string;
      password: string;
      baseCurrency: string;
    }): Promise<AuthResult> {
      const passwordHash = await hashPassword(input.password);

      try {
        return await db.transaction(async (tx) => {
          const user = await createUsersRepository(tx).insert({
            email: input.email,
            passwordHash,
            baseCurrency: input.baseCurrency,
          });

          return { user, tokens: await issueTokens(tx, user.id) };
        });
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) {
          throw new AppError(409, "email_taken", "An account with this email already exists");
        }

        throw err;
      }
    },

    async login(input: { email: string; password: string }): Promise<AuthResult> {
      const user = await createUsersRepository(db).findByEmail(input.email);
      const valid = user
        ? await verifyPassword(user.passwordHash, input.password)
        : await verifyAgainstDummy(input.password);

      if (!user || !valid) throw invalidCredentials();

      return { user, tokens: await issueTokens(db, user.id) };
    },

    /**
     * Rotates a refresh token. Presenting an already-revoked token is treated
     * as theft: the whole token family is revoked and the client must log in
     * again.
     */
    async refresh(refreshToken: string): Promise<IssuedTokens> {
      const tokenHash = hashRefreshToken(refreshToken);

      // The family revocation must commit, so the outcome is returned from the
      // transaction and the error is thrown after it.
      const outcome = await db.transaction(async (tx) => {
        const repo = createRefreshTokensRepository(tx);
        const row = await repo.findByHashForUpdate(tokenHash);

        if (!row) return { ok: false as const };

        if (row.revokedAt) {
          await repo.revokeFamily(row.familyId);
          return { ok: false as const };
        }

        if (row.expiresAt.getTime() <= now().getTime()) return { ok: false as const };

        await repo.revoke(row.id);

        return { ok: true as const, tokens: await issueTokens(tx, row.userId, row.familyId) };
      });

      if (!outcome.ok) throw invalidRefreshToken();

      return outcome.tokens;
    },

    /** Revokes the token family of the given refresh token. Unknown tokens are ignored. */
    async logout(refreshToken: string): Promise<void> {
      const repo = createRefreshTokensRepository(db);
      const row = await repo.findByHash(hashRefreshToken(refreshToken));

      if (row) await repo.revokeFamily(row.familyId);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
