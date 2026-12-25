import { randomUUID } from "node:crypto";

import type { AuthConfig } from "../../app/config/env.js";
import { isUniqueViolation, type Database } from "../../infrastructure/database/client.js";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { AppError, unauthorized } from "../../shared/errors/app-error.js";
import { createUsersRepository } from "../users/users.repository.js";

import { invalidCode, takeCode } from "./email-codes.js";
import { createEmailCodesRepository } from "./email-codes.repository.js";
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

export interface LoginResult extends AuthResult {
  /** The account was waiting to be erased, and this login took the deletion back. */
  restored: boolean;
}

export type AccessTokenSigner = (userId: string, sessionVersion: number) => string;

const DAY_MS = 24 * 60 * 60 * 1000;

const invalidCredentials = () =>
  new AppError(401, "invalid_credentials", "Invalid email or password");

const emailTaken = () =>
  new AppError(409, "email_taken", "An account with this email already exists");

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

  // The codes are hashed with a key only the server holds.
  const codeKey = config.jwtAccessSecret;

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
    /**
     * With `code` the account is created only if it is the one sent to the address, which is then
     * confirmed. Without it (a server that cannot send mail) the address stays unconfirmed.
     */
    async register(input: {
      email: string;
      password: string;
      baseCurrency: string;
      code?: string | undefined;
    }): Promise<AuthResult> {
      const passwordHash = await hashPassword(input.password);

      const { code } = input;

      let result: AuthResult | undefined;

      try {
        result = await db.transaction(async (tx) => {
          if (code !== undefined) {
            const taken = await takeCode(tx, {
              key: codeKey,
              purpose: "register",
              subject: input.email,
              code,
              at: now(),
            });

            if (!taken) return undefined;
          }

          const user = await createUsersRepository(tx).insert({
            email: input.email,
            passwordHash,
            baseCurrency: input.baseCurrency,
            ...(code === undefined ? {} : { emailVerifiedAt: now() }),
          });

          return { user, tokens: await issueTokens(tx, user) };
        });
      } catch (err) {
        if (isUniqueViolation(err, "users_email_unique")) throw emailTaken();

        throw err;
      }

      if (!result) throw invalidCode();

      return result;
    },

    async login(input: { email: string; password: string }): Promise<LoginResult> {
      const user = await createUsersRepository(db).findByEmail(input.email);

      const valid = user
        ? await verifyPassword(user.passwordHash, input.password)
        : await verifyAgainstDummy(input.password);

      if (!user || !valid) throw invalidCredentials();

      if (user.deletedAt) {
        const restored = await createUsersRepository(db).update(user.id, { deletedAt: null });

        return { user: restored ?? user, tokens: await issueTokens(db, user), restored: true };
      }

      return { user, tokens: await issueTokens(db, user), restored: false };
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
        await users.update(userId, { pendingEmail: null });
        await createEmailCodesRepository(tx).deleteAllForUser(userId);

        const sessionVersion = await users.bumpSessionVersion(userId);

        return issueTokens(tx, { id: userId, sessionVersion });
      });
    },

    /** Sets a new password by the code of a reset letter and ends every session. */
    async resetPassword(input: {
      email: string;
      code: string;
      newPassword: string;
    }): Promise<void> {
      // Hashed first: the time of the answer does not depend on whether the code was good.
      const passwordHash = await hashPassword(input.newPassword);

      const done = await db.transaction(async (tx) => {
        const taken = await takeCode(tx, {
          key: codeKey,
          purpose: "reset",
          subject: input.email,
          code: input.code,
          at: now(),
        });

        const users = createUsersRepository(tx);

        const user = taken?.userId ? await users.findById(taken.userId) : undefined;

        if (!user || user.email !== input.email) return false;

        // The code came from the mailbox, so it proves the address as well.
        await users.update(user.id, {
          passwordHash,
          emailVerifiedAt: user.emailVerifiedAt ?? now(),
          // Whoever takes the account back must not be left with a change they never made.
          pendingEmail: null,
        });
        await users.bumpSessionVersion(user.id);
        await createRefreshTokensRepository(tx).revokeAllForUser(user.id);
        await createEmailCodesRepository(tx).deleteAllForUser(user.id);

        return true;
      });

      if (!done) throw invalidCode();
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
