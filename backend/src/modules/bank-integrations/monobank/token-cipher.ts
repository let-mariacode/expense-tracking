import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Bank tokens at rest: AES-256-GCM, a random 96-bit nonce per encryption, a
 * 128-bit authentication tag, and the owner's user id as additional data, so a
 * ciphertext copied to another user does not decrypt. Each record names the
 * key version it was written with. See docs/phase-5-monobank.md.
 */
export interface EncryptedToken {
  ciphertext: string;
  nonce: string;
  authTag: string;
  keyVersion: number;
}

export type TokenKeys = ReadonlyMap<number, Buffer>;

export const KEY_BYTES = 32;

/** Parses "1:<base64 of 32 bytes>,2:<...>". Errors never include key material. */
export function parseTokenKeys(text: string): TokenKeys {
  const keys = new Map<number, Buffer>();

  for (const entry of text.split(",")) {
    const match = /^\s*([1-9]\d{0,5}):([A-Za-z0-9+/_-]+={0,2})\s*$/.exec(entry);
    const key = match ? Buffer.from(match[2] as string, "base64") : undefined;

    if (!match || key?.length !== KEY_BYTES) {
      throw new Error("Expected `version:base64` pairs with 32-byte keys");
    }

    if (keys.has(Number(match[1]))) throw new Error("A key version appears twice");

    keys.set(Number(match[1]), key);
  }

  return keys;
}

/** New tokens are written with the highest version; older ones stay readable. */
export function createTokenCipher(keys: TokenKeys) {
  const current = Math.max(...keys.keys());

  const keyOf = (version: number): Buffer => {
    const key = keys.get(version);

    if (!key) throw new Error(`No encryption key with version ${version}`);

    return key;
  };

  return {
    encrypt(token: string, userId: string): EncryptedToken {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", keyOf(current), nonce, { authTagLength: 16 });

      cipher.setAAD(Buffer.from(userId));

      const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);

      return {
        ciphertext: ciphertext.toString("base64"),
        nonce: nonce.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        keyVersion: current,
      };
    },

    decrypt(encrypted: EncryptedToken, userId: string): string {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        keyOf(encrypted.keyVersion),
        Buffer.from(encrypted.nonce, "base64"),
        { authTagLength: 16 },
      );

      decipher.setAAD(Buffer.from(userId));
      decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));

      return Buffer.concat([
        decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}

export type TokenCipher = ReturnType<typeof createTokenCipher>;
