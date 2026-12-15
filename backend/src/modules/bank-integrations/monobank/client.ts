import { z } from "zod";

/**
 * The Monobank Personal API as the application sees it. The fake client
 * (fake-client.ts) and the HTTP client (http-client.ts) implement it.
 * Amounts are integers in minor units, as the bank sends them.
 * Source of the shapes: https://api.monobank.ua/docs/index.html (v250818).
 */
const minorUnits = z.number().int().refine(Number.isSafeInteger, "Not a safe integer");

export const accountSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.string().max(40).default("unknown"),
  currencyCode: z.number().int(),
  balance: minorUnits,
  creditLimit: minorUnits.default(0),
  maskedPan: z.array(z.string().max(32)).default([]),
});

/** A savings jar. Its statement is read like an account's, by its id. */
export const jarSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().max(200).default(""),
  currencyCode: z.number().int(),
  balance: minorUnits,
});

export const clientInfoSchema = z.object({
  clientId: z.string().min(1),
  /** The URL the bank sends events to; empty or absent when there is none. */
  webHookUrl: z.string().max(2000).optional(),
  accounts: z.array(accountSchema).default([]),
  jars: z.array(jarSchema).default([]),
});

export const statementItemSchema = z.looseObject({
  id: z.string().min(1).max(128),
  /** Unix seconds. */
  time: z.number().int().positive(),
  description: z.string().max(2000).default(""),
  mcc: z.number().int().min(0).max(9999).optional(),
  hold: z.boolean().default(false),
  /** In the account's currency. */
  amount: minorUnits,
  /** In the currency of the operation. */
  operationAmount: minorUnits,
  currencyCode: z.number().int(),
  balance: minorUnits.optional(),
  /** The code before the bank re-coded it; differs from `mcc` for some transfers. */
  originalMcc: z.number().int().min(0).max(9999).optional(),
  /** In the account's currency. */
  cashbackAmount: minorUnits.optional(),
  /** The bank's commission in the account's currency. */
  commissionRate: minorUnits.optional(),
  /** The client's own note in the Monobank app. */
  comment: z.string().max(2000).optional(),
  counterName: z.string().max(500).optional(),
  counterEdrpou: z.string().max(40).optional(),
  counterIban: z.string().max(64).optional(),
});

export const statementSchema = z.array(statementItemSchema);

export type MonobankAccount = z.infer<typeof accountSchema>;
export type MonobankJar = z.infer<typeof jarSchema>;
export type ClientInfo = z.infer<typeof clientInfoSchema>;
export type StatementItem = z.infer<typeof statementItemSchema>;

export interface StatementRequest {
  accountId: string;
  from: Date;
  to: Date;
}

export interface MonobankClient {
  getClientInfo(token: string): Promise<ClientInfo>;
  /** Newest first, at most STATEMENT_PAGE_SIZE items, counted back from `to`. */
  getStatement(token: string, request: StatementRequest): Promise<StatementItem[]>;
  /** An empty URL removes the webhook. */
  setWebhook(token: string, url: string): Promise<void>;
}

export type MonobankErrorKind = "invalid_token" | "rate_limited" | "unavailable";

/** Messages never contain the token or the response body. */
export class MonobankError extends Error {
  constructor(
    readonly kind: MonobankErrorKind,
    message: string,
  ) {
    super(message);

    this.name = "MonobankError";
  }
}

/** 31 days. The bank allows 31 days and 1 hour. */
export const STATEMENT_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;

export const STATEMENT_PAGE_SIZE = 500;

export const STATEMENT_INTERVAL_MS = 60 * 1000;
