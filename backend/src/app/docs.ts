import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import swaggerUi from "@fastify/swagger-ui";
import { unauthorized } from "../shared/errors/app-error.js";

/**
 * Who may open the API documentation (`/docs`, `/docs/json`).
 *
 * - `open`: anyone. Development and tests only; production refuses it.
 * - `protected`: HTTP Basic credentials from the environment.
 * - `off`: the routes do not exist (the production default).
 */
export type DocsConfig =
  | { mode: "open" }
  | { mode: "off" }
  | { mode: "protected"; username: string; password: string };

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Compares digests, so the check takes the same time wherever the values differ. */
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

  // A plugin of its own, so the credentials check covers only the documentation routes.
  await app.register(async (scope) => {
    if (docs.mode === "protected") {
      scope.addHook("onRequest", async (request, reply) => {
        const given = basicCredentials(request.headers.authorization);

        // Both comparisons always run, so a wrong user name is not told apart from a wrong password.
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
