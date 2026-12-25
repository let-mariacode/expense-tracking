import { createHash } from "node:crypto";

import type { Logger } from "pino";

import type { Mailer } from "./mailer.js";

/** Letters one address can get in a day, whoever asks for them. */
export const LETTERS_PER_ADDRESS_PER_DAY = 10;

/** Resend's free plan stops at a hundred a day: warn before it does. */
export const DAILY_LETTERS_WARNING = 80;

export interface SendCounter {
  /** Adds one and returns the new number; the count is forgotten after `ttlSeconds`. */
  add(key: string, ttlSeconds: number): Promise<number>;
  /** Takes one back: the letter it counted was not sent. */
  remove(key: string): Promise<void>;
}

export function redisSendCounter(redis: {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  decr(key: string): Promise<number>;
}): SendCounter {
  return {
    async add(key, ttlSeconds) {
      const count = await redis.incr(key);

      if (count === 1) await redis.expire(key, ttlSeconds);

      return count;
    },

    async remove(key) {
      await redis.decr(key);
    },
  };
}

/** Drops the letters over the daily limit of an address, and warns when the day's total is high. */
export function createLimitedMailer(
  mailer: Mailer,
  counter: SendCounter,
  logger: Pick<Logger, "warn">,
  now: () => Date = () => new Date(),
): Mailer {
  return {
    async send(mail) {
      const day = now().toISOString().slice(0, 10);

      const recipient = createHash("sha256").update(mail.to.toLowerCase()).digest("hex");

      const toRecipientKey = `mail:to:${recipient}:${day}`;

      const totalKey = `mail:total:${day}`;

      const toRecipient = await counter.add(toRecipientKey, 24 * 60 * 60);

      if (toRecipient > LETTERS_PER_ADDRESS_PER_DAY) {
        logger.warn({ limit: LETTERS_PER_ADDRESS_PER_DAY }, "Letter dropped: address at its limit");

        return;
      }

      const total = await counter.add(totalKey, 24 * 60 * 60);

      if (total === DAILY_LETTERS_WARNING) {
        logger.warn({ alert: "mail_volume", letters: total }, "Many letters were sent today");
      }

      try {
        await mailer.send(mail);
      } catch (err) {
        // A retry of the same letter must not use up the day of the address.
        await counter.remove(toRecipientKey);
        await counter.remove(totalKey);

        throw err;
      }
    },
  };
}
