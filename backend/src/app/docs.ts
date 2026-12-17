import { createHash, timingSafeEqual } from "node:crypto";

import swaggerUi from "@fastify/swagger-ui";
import type { FastifyInstance } from "fastify";

import { unauthorized } from "../shared/errors/app-error.js";

export type DocsConfig =
  | { mode: "open" }
  | { mode: "off" }
  | { mode: "protected"; username: string; password: string };

const digest = (value: string) => createHash("sha256").update(value).digest();

function sameText(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

function basicCredentials(header: string | undefined): { user: string; password: string } | null {
  if (!header?.startsWith("Basic ")) return null;

  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const colon = decoded.indexOf(":");

  if (colon < 0) return null;

  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

export async function registerDocs(app: FastifyInstance, docs: DocsConfig): Promise<void> {
  if (docs.mode === "off") return;

  await app.register(async (scope) => {
    if (docs.mode === "protected") {
      scope.addHook("onRequest", async (request, reply) => {
        const given = basicCredentials(request.headers.authorization);

        const userOk = sameText(given?.user ?? "", docs.username);
        const passwordOk = sameText(given?.password ?? "", docs.password);

        if (given && userOk && passwordOk) return;

        reply.header("www-authenticate", 'Basic realm="API documentation", charset="UTF-8"');

        throw unauthorized("API documentation requires credentials");
      });
    }

    await scope.register(swaggerUi, { routePrefix: "/docs" });
  });
}
