import { z } from "zod";

const minorUnits = z.number().int().refine(Number.isSafeInteger, "Not a safe integer");

export const accountSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.string().max(40).default("unknown"),
  currencyCode: z.number().int(),
  balance: minorUnits,
  creditLimit: minorUnits.default(0),
  maskedPan: z.array(z.string().max(32)).default([]),
});

export const jarSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().max(200).default(""),
  currencyCode: z.number().int(),
  balance: minorUnits,
});

export const clientInfoSchema = z.object({
  clientId: z.string().min(1),
  webHookUrl: z.string().max(2000).optional(),
  accounts: z.array(accountSchema).default([]),
  jars: z.array(jarSchema).default([]),
});

export const statementItemSchema = z.looseObject({
  id: z.string().min(1).max(128),
  time: z.number().int().positive(),
  description: z.string().max(2000).default(""),
  mcc: z.number().int().min(0).max(9999).optional(),
  hold: z.boolean().default(false),
  amount: minorUnits,
  operationAmount: minorUnits,
  currencyCode: z.number().int(),
  balance: minorUnits.optional(),
  originalMcc: z.number().int().min(0).max(9999).optional(),
  cashbackAmount: minorUnits.optional(),
  commissionRate: minorUnits.optional(),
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
  getStatement(token: string, request: StatementRequest): Promise<StatementItem[]>;
  setWebhook(token: string, url: string): Promise<void>;
}

export type MonobankErrorKind = "invalid_token" | "rate_limited" | "unavailable";

export class MonobankError extends Error {
  constructor(
    readonly kind: MonobankErrorKind,
    message: string,
  ) {
    super(message);

    this.name = "MonobankError";
  }
}

export const STATEMENT_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;

export const STATEMENT_PAGE_SIZE = 500;

export const STATEMENT_INTERVAL_MS = 60 * 1000;
