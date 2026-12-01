import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { AppError } from "../../shared/errors/app-error.js";
import type { ErrorResponse } from "../../shared/errors/error-response.js";

/**
 * One error shape for every response: { error: { code, message, details? } }.
 * 5xx responses never include internal messages, SQL or stack traces.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler<FastifyError>((err, request, reply) => {
    if (err instanceof AppError) {
      const body: ErrorResponse = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      };

      return reply.status(err.statusCode).send(body);
    }

    if (hasZodFastifySchemaValidationErrors(err)) {
      const body: ErrorResponse = {
        error: {
          code: "validation_error",
          message: "Request validation failed",
          details: err.validation.map((v) => ({
            path: `${err.validationContext ?? "request"}${v.instancePath.replaceAll("/", ".")}`,
            message: v.message ?? "Invalid value",
          })),
        },
      };

      return reply.status(400).send(body);
    }

    const status = err.statusCode ?? 500;

    if (status >= 400 && status < 500) {
      // Fastify and its plugins (body parser, rate limit) produce safe 4xx messages.
      const body: ErrorResponse = {
        error: { code: status === 429 ? "rate_limited" : "bad_request", message: err.message },
      };

      return reply.status(status).send(body);
    }

    request.log.error({ err }, "Unhandled error");

    const body: ErrorResponse = {
      error: { code: "internal_error", message: "Internal server error" },
    };

    return reply.status(500).send(body);
  });

  app.setNotFoundHandler((_request, reply) => {
    const body: ErrorResponse = { error: { code: "not_found", message: "Route not found" } };

    return reply.status(404).send(body);
  });
}
