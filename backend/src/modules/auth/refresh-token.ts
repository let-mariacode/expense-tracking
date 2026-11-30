import { createHash, randomBytes } from "node:crypto";

/** 256 bits of randomness, base64url encoded (43 characters). */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 hex (64 characters). A fast hash is fine because the input is high-entropy. */
export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
