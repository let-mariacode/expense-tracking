import { randomUUID } from "node:crypto";

import type { AuthConfig } from "../../app/config/env.js";
import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError, unauthorized } from "../../shared/errors/app-error.js";
import { createUsersRepository } from "../users/users.repository.js";

import { createEmailVerificationRepository } from "./email-verification.repository.js";
import { createPasswordResetRepository } from "./password-reset.repository.js";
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

export type AccessTokenSigner = (userId: string, sessionVersion: number) => string;

const DAY_MS = 24 * 60 * 60 * 1000;

const invalidCredentials = () =>
  new AppError(401, "invalid_credentials", "Invalid email or password");

const invalidPassword = () =>
  new AppError(403, "invalid_password", "The current password is not correct");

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
    { id: userId, sessionVersion }: Pick<UserRow, "id" | "sessionVersion">,
    familyId: string = randomUUID(),
  ): Promise<IssuedTokens> {
    const refreshToken = generateRefreshToken();

    const expiresMs = now().getTime() + config.refreshTokenTtlDays * DAY_MS;

    const refreshTokenExpiresAt = new Date(Math.floor(expiresMs / 1000) * 1000);

    await createRefreshTokensRepository(tx).insert({
      userId,
      familyId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
    });

    return {
      accessToken: signAccessToken(userId, sessionVersion),
      accessTokenExpiresIn: config.accessTokenTtlSeconds,
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  return {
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

          return { user, tokens: await issueTokens(tx, user) };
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

      if (user.deletedAt) {
        const restored = await createUsersRepository(db).update(user.id, { deletedAt: null });

        return { user: restored ?? user, tokens: await issueTokens(db, user) };
      }

      return { user, tokens: await issueTokens(db, user) };
    },

    async refresh(refreshToken: string): Promise<IssuedTokens> {
      const tokenHash = hashRefreshToken(refreshToken);

      const outcome = await db.transaction(async (tx) => {
        const repo = createRefreshTokensRepository(tx);

        const row = await repo.findByHashForUpdate(tokenHash);

        if (!row) return { ok: false as const };

        if (row.revokedAt) {
          await repo.revokeFamily(row.familyId);

          return { ok: false as const };
        }

        if (row.expiresAt.getTime() <= now().getTime()) return { ok: false as const };

        const user = await createUsersRepository(tx).findById(row.userId);

        if (!user || user.deletedAt) return { ok: false as const };

        await repo.revoke(row.id);

        return { ok: true as const, tokens: await issueTokens(tx, user, row.familyId) };
      });

      if (!outcome.ok) throw invalidRefreshToken();

      return outcome.tokens;
    },

    async changePassword(
      userId: string,
      input: { currentPassword: string; newPassword: string },
    ): Promise<IssuedTokens> {
      const user = await createUsersRepository(db).findById(userId);

      if (!user) throw unauthorized();

      if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
        throw invalidPassword();
      }

      const passwordHash = await hashPassword(input.newPassword);

      return db.transaction(async (tx) => {
        const users = createUsersRepository(tx);

        await users.update(userId, { passwordHash });
        await createRefreshTokensRepository(tx).revokeAllForUser(userId);
        await createPasswordResetRepository(tx).deleteAllForUser(userId);
        await users.update(userId, { pendingEmail: null });
        await createEmailVerificationRepository(tx).deleteAllForUser(userId);

        const sessionVersion = await users.bumpSessionVersion(userId);

        return issueTokens(tx, { id: userId, sessionVersion });
      });
    },

    /** Sets a new password by the token of a reset letter and ends every session. */
    async resetPassword(input: { token: string; newPassword: string }): Promise<void> {
      // Hashed first: the time of the answer does not depend on whether the token was good.
      const passwordHash = await hashPassword(input.newPassword);

      await db.transaction(async (tx) => {
        const resets = createPasswordResetRepository(tx);

        const userId = await resets.consume(hashRefreshToken(input.token), now());

        if (!userId) {
          throw new AppError(400, "invalid_reset_token", "The link is not valid or has expired");
        }

        const users = createUsersRepository(tx);

        await users.update(userId, { passwordHash });
        await users.bumpSessionVersion(userId);
        await createRefreshTokensRepository(tx).revokeAllForUser(userId);
        await resets.deleteAllForUser(userId);

        // Whoever takes the account back must not be left with an address change they never made.
        await users.update(userId, { pendingEmail: null });
        await createEmailVerificationRepository(tx).deleteAllForUser(userId);
      });
    },

    /**
     * Opens the link of a verification letter. Returns the address the account had before, when
     * the link changed it.
     */
    async verifyEmail(token: string): Promise<{ oldEmail: string; newEmail: string } | null> {
      const invalid = () =>
        new AppError(400, "invalid_verification_token", "The link is not valid or has expired");

      try {
        return await db.transaction(async (tx) => {
          const tokens = createEmailVerificationRepository(tx);
          const users = createUsersRepository(tx);

          const found = await tokens.consume(hashRefreshToken(token), now());

          const user = found && (await users.findById(found.userId));

          if (!found || !user || user.deletedAt) throw invalid();

          if (found.email === user.email) {
            await users.update(user.id, { emailVerifiedAt: user.emailVerifiedAt ?? now() });

            return null;
          }

          if (found.email !== user.pendingEmail) throw invalid();

          await users.update(user.id, {
            email: found.email,
            pendingEmail: null,
            emailVerifiedAt: now(),
          });

          await tokens.deleteAllForUser(user.id);

          // A reset letter sent to the old address must not open the account any more.
          await createPasswordResetRepository(tx).deleteAllForUser(user.id);

          return { oldEmail: user.email, newEmail: found.email };
        });
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) {
          throw new AppError(409, "email_taken", "An account with this email already exists");
        }

        throw err;
      }
    },

    async logoutEverywhere(userId: string): Promise<void> {
      await db.transaction(async (tx) => {
        await createRefreshTokensRepository(tx).revokeAllForUser(userId);
        await createUsersRepository(tx).bumpSessionVersion(userId);
      });
    },

    async logout(refreshToken: string): Promise<void> {
      const repo = createRefreshTokensRepository(db);

      const row = await repo.findByHash(hashRefreshToken(refreshToken));

      if (row) await repo.revokeFamily(row.familyId);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
