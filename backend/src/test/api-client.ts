import type { FastifyInstance } from "fastify";
import { expect } from "vitest";

/** A registered user making authenticated requests against a test app. */
export async function registerClient(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email, password: "correct horse battery" },
  });

  expect(res.statusCode).toBe(201);

  const body = res.json<{ user: { id: string }; tokens: { access_token: string } }>();
  const headers = { authorization: `Bearer ${body.tokens.access_token}` };

  return {
    userId: body.user.id,
    get: (url: string) => app.inject({ method: "GET", url: `/api/v1${url}`, headers }),
    post: (url: string, payload: object) =>
      app.inject({ method: "POST", url: `/api/v1${url}`, headers, payload }),
    put: (url: string, payload: object) =>
      app.inject({ method: "PUT", url: `/api/v1${url}`, headers, payload }),
    patch: (url: string, payload: object) =>
      app.inject({ method: "PATCH", url: `/api/v1${url}`, headers, payload }),
    delete: (url: string) => app.inject({ method: "DELETE", url: `/api/v1${url}`, headers }),
  };
}

export type TestClient = Awaited<ReturnType<typeof registerClient>>;
