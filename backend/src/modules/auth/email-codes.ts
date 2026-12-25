import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import type { Database } from "../../infrastructure/database/client.js";
import type { EmailCodeRow } from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { CODE_LENGTH } from "../../shared/validation/email-code.js";

import { createEmailCodesRepository, type CodePurpose } from "./email-codes.repository.js";

export const CODE_TTL_MINUTES = 30;

/** Wrong guesses after which a code stops working, right or not. */
export const CODE_MAX_ATTEMPTS = 5;

/** One answer for a wrong, expired, used up or never sent code: it says nothing about accounts. */
export const invalidCode = () =>
  new AppError(400, "invalid_code", "The code is not correct or has expired");

/** With a `seed` the same letter gets the same code again, without the code being kept anywhere. */
export function generateCode(key: string, seed?: string): string {
  const number =
    seed === undefined
      ? randomInt(0, 10 ** CODE_LENGTH)
      : createHmac("sha256", key).update(`letter\0${seed}`).digest().readUIntBE(0, 6) %
        10 ** CODE_LENGTH;

  return String(number).padStart(CODE_LENGTH, "0");
}

export function hashCode(key: string, purpose: CodePurpose, subject: string, code: string): string {
  return createHmac("sha256", key)
    .update(`email-code\0${purpose}\0${subject}\0${code}`)
    .digest("hex");
}

/** Saves a new code and returns it, to be written into the letter. */
export async function issueCode(
  db: Database,
  input: {
    key: string;
    purpose: CodePurpose;
    subject: string;
    email: string;
    userId: string | null;
    at: Date;
    /** Names the request: a retry of its letter then carries the same code. */
    seed?: string | undefined;
  },
): Promise<string> {
  const { key, purpose, subject, email, userId, at, seed } = input;

  const repo = createEmailCodesRepository(db);

  const code = generateCode(key, seed && `${seed}\0${purpose}\0${subject}`);

  await repo.deleteExpired(at);

  await repo.put({
    purpose,
    subject,
    email,
    userId,
    codeHash: hashCode(key, purpose, subject, code),
    expiresAt: new Date(at.getTime() + CODE_TTL_MINUTES * 60 * 1000),
  });

  return code;
}

/**
 * Takes the code out of the table when it is right, and counts the attempt when it is not. Run it
 * inside a transaction, and do not throw there for a wrong code: the count would be rolled back.
 */
export async function takeCode(
  tx: Database,
  input: { key: string; purpose: CodePurpose; subject: string; code: string; at: Date },
): Promise<EmailCodeRow | undefined> {
  const { key, purpose, subject, code, at } = input;

  const repo = createEmailCodesRepository(tx);

  const row = await repo.findForUpdate(purpose, subject);

  if (!row || row.expiresAt <= at || row.attempts >= CODE_MAX_ATTEMPTS) return undefined;

  const given = Buffer.from(hashCode(key, purpose, subject, code));

  if (!timingSafeEqual(given, Buffer.from(row.codeHash))) {
    await repo.countAttempt(row.id);

    return undefined;
  }

  await repo.delete(purpose, subject);

  return row;
}
