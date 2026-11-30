import { z } from "zod";

/**
 * Response shapes of the backend (docs/auth.md, docs/phase-0-foundations.md).
 * Every response is validated before use: API data is untrusted input.
 */
export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  base_currency: z.string().regex(/^[A-Z]{3}$/),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export type User = z.infer<typeof userSchema>;

export const tokensSchema = z.object({
  token_type: z.literal("Bearer"),
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token_expires_at: z.iso.datetime(),
});

export const authResponseSchema = z.object({ user: userSchema, tokens: tokensSchema });

export type AuthResponse = z.infer<typeof authResponseSchema>;

export const refreshResponseSchema = z.object({ tokens: tokensSchema });

export const currenciesResponseSchema = z.object({
  currencies: z.array(z.object({ code: z.string(), minor_units: z.number().int() })),
});

export type Currency = z.infer<typeof currenciesResponseSchema>["currencies"][number];

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export type ErrorDetail = { path: string; message: string };
