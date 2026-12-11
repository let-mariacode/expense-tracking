import type { FastifyInstance } from "fastify";
import { expect } from "vitest";

/** The body of a multipart/form-data request, built by hand so tests do not need a client library. */
export function multipartBody(
  fields: Record<string, string>,
  file?: { name: string; type: string; content: Buffer; field?: string },
): { body: Buffer; contentType: string } {
  const boundary = "----test-boundary-7d1f3a";
  const parts: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }

  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field ?? "file"}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      ),
      file.content,
      Buffer.from("\r\n"),
    );
  }

  parts.push(Buffer.from(`--${boundary}--\r\n`));

  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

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
    /** A multipart/form-data upload: text fields and optionally one file. */
    upload: (
      url: string,
      fields: Record<string, string>,
      file?: { name: string; type: string; content: Buffer; field?: string },
    ) => {
      const form = multipartBody(fields, file);

      return app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { ...headers, "content-type": form.contentType },
        payload: form.body,
      });
    },
    put: (url: string, payload: object) =>
      app.inject({ method: "PUT", url: `/api/v1${url}`, headers, payload }),
    patch: (url: string, payload: object) =>
      app.inject({ method: "PATCH", url: `/api/v1${url}`, headers, payload }),
    delete: (url: string, payload?: object) =>
      app.inject({
        method: "DELETE",
        url: `/api/v1${url}`,
        headers,
        ...(payload ? { payload } : {}),
      }),
  };
}

export type TestClient = Awaited<ReturnType<typeof registerClient>>;
