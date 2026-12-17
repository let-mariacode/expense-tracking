import { http, HttpResponse } from "msw";

import { tokensFixture, userFixture, walletsFixture } from "../fixtures/index.ts";

export const handlers = [
  http.post("/api/v1/auth/refresh", () => HttpResponse.json({ tokens: tokensFixture })),

  http.get("/api/v1/users/me", () => HttpResponse.json(userFixture)),

  http.get("/api/v1/wallets", () => HttpResponse.json({ wallets: walletsFixture })),
];
