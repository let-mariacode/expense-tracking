import type { AuthResponse } from "@/api/schemas.ts";

export const userFixture: AuthResponse["user"] = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "demo@example.com",
  email_verified: true,
  pending_email: null,
  name: null,
  base_currency: "UAH",
  timezone: "Europe/Kyiv",
  ai_suggestions: true,
  ai_suggestions_answered: true,
  created_at: "2026-01-10T09:00:00.000Z",
  updated_at: "2026-01-10T09:00:00.000Z",
};

export const tokensFixture: AuthResponse["tokens"] = {
  token_type: "Bearer",
  access_token: "mock-access-token",
  expires_in: 900,
  refresh_token_expires_at: "2099-01-01T00:00:00.000Z",
};
