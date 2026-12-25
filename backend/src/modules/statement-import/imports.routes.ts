import multipart from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { AppError } from "../../shared/errors/app-error.js";
import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { createRequestLimit } from "../../shared/http/request-limit.js";

import {
  importDetailResponseSchema,
  importFieldsSchema,
  importResponseSchema,
  importRowResponseSchema,
  importRowsQuerySchema,
  listImportsQuerySchema,
  previewFieldsSchema,
  previewResponseSchema,
  toImportResponse,
  toPreviewResponse,
} from "./imports.schemas.js";
import type { ImportsService } from "./imports.service.js";
import { MAX_UPLOAD_BYTES } from "./readers/limits.js";

function uploadError(err: unknown): AppError | undefined {
  const code = (err as { code?: string }).code;

  if (code === "FST_REQ_FILE_TOO_LARGE")
    return new AppError(413, "file_too_large", "The file is larger than 10 MB");

  if (code?.startsWith("FST_"))
    return new AppError(400, "invalid_upload", "The upload is not a valid multipart form");

  return undefined;
}

/** The fields and the single file of a multipart upload. */
async function readUpload(request: FastifyRequest) {
  if (!request.isMultipart()) {
    throw new AppError(415, "unsupported_media_type", "Send the statement as multipart/form-data");
  }

  const fields: Record<string, string> = {};

  let file: { filename: string; mimeType: string; content: Buffer } | undefined;

  try {
    for await (const part of request.parts()) {
      if (part.type === "file") {
        if (part.fieldname !== "file" || file) {
          throw new AppError(400, "invalid_upload", "Send exactly one file, in the field `file`");
        }

        file = {
          filename: part.filename,
          mimeType: part.mimetype,
          content: await part.toBuffer(),
        };
      } else if (typeof part.value === "string") {
        fields[part.fieldname] = part.value;
      }
    }
  } catch (err) {
    throw uploadError(err) ?? err;
  }

  if (!file) throw new AppError(400, "invalid_upload", "The file is missing");

  return { fields, file };
}

function validFields<T>(schema: z.ZodType<T>, fields: Record<string, string>): T {
  const parsed = schema.safeParse(fields);

  if (parsed.success) return parsed.data;

  throw new AppError(
    400,
    "validation_error",
    "Request validation failed",
    parsed.error.issues.map((issue) => ({
      path: `body.${issue.path.join(".")}`,
      message: issue.message,
    })),
  );
}

const DETAIL_ERRORS = 100;

const PREVIEWS_PER_MINUTE = 10;

export const importsRoutes: FastifyPluginAsyncZod<{
  importsService: ImportsService;
  rateLimited: boolean;
}> = async (app, { importsService, rateLimited }) => {
  const previewLimit = rateLimited
    ? createRequestLimit(
        app,
        "pdf-preview",
        [{ max: PREVIEWS_PER_MINUTE, seconds: 60 }],
        (request) => request.userId,
      )
    : undefined;

  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, fieldSize: 20_000, parts: 8 },
  });

  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["imports"], security: [{ bearerAuth: [] }] };

  const params = z.object({ id: z.uuid() });

  app.post(
    "/transactions/import",
    {
      schema: {
        ...common,
        summary: "Import a bank statement (CSV, XLSX or PDF; up to 10 MB)",
        description:
          "Multipart form with the fields `wallet_id`, `bank_format` (`privatbank`, `revolut`, `wise` or `generic`), " +
          "`mapping` (only for `generic`: a JSON text, see docs/phase-4-statement-import.md) and the file in `file`. " +
          "The file is checked here (extension, type, real content, size) and parsed in the background: " +
          "the answer is the import in the `pending` state; poll GET /imports/{id} until it is `completed` or `failed`. " +
          "Importing the same or an overlapping statement again adds nothing twice.",
        consumes: ["multipart/form-data"],
        response: {
          202: importResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
          429: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { fields, file } = await readUpload(request);

      const data = validFields(importFieldsSchema, fields);

      const created = await importsService.create(request.userId, {
        walletId: data.wallet_id,
        format: data.bank_format,
        filename: file.filename,
        mimeType: file.mimeType,
        content: file.content,
        mapping: fields.mapping,
      });

      return reply.status(202).send(toImportResponse(created));
    },
  );

  app.post(
    "/transactions/import/preview",
    {
      schema: {
        ...common,
        summary: "Show how a PDF statement of an unknown bank would be read",
        description:
          "Multipart form with `wallet_id`, the PDF in `file` and, to correct what was found, " +
          "`mapping` (as for the import) and `header_line`. Nothing is stored. " +
          "Import the file afterwards with `bank_format=generic` and the confirmed mapping.",
        consumes: ["multipart/form-data"],
        response: {
          200: previewResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      if (previewLimit) await previewLimit(request, reply);

      const { fields, file } = await readUpload(request);

      const data = validFields(previewFieldsSchema, fields);

      return toPreviewResponse(
        await importsService.preview(request.userId, {
          walletId: data.wallet_id,
          content: file.content,
          mapping: fields.mapping,
          headerLine: data.header_line,
        }),
      );
    },
  );

  app.get(
    "/imports",
    {
      schema: {
        ...common,
        summary: "Recent imports, newest first",
        querystring: listImportsQuerySchema,
        response: {
          200: z.object({ imports: z.array(importResponseSchema) }),
          401: errorResponseSchema,
        },
      },
    },
    async (request) => ({
      imports: (await importsService.list(request.userId, request.query.limit)).map(
        toImportResponse,
      ),
    }),
  );

  app.get(
    "/imports/:id",
    {
      schema: {
        ...common,
        summary: "State and result of an import",
        params,
        response: {
          200: importDetailResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const found = await importsService.get(request.userId, request.params.id);

      const { rows } = await importsService.rows(request.userId, found.id, {
        status: "error",
        limit: DETAIL_ERRORS,
      });

      const duplicates = await importsService.possibleDuplicates(request.userId, found.id);

      return {
        ...toImportResponse(found),
        possible_duplicates_count: duplicates.total,
        possible_duplicates: duplicates.items.map((item) => ({
          transaction_id: item.newId,
          existing_transaction_id: item.existingId,
          description: item.newDescription,
          existing_description: item.existingDescription,
          occurred_at: item.occurredAt.toISOString(),
          amount: item.amount,
          currency: item.currency,
        })),
        errors: rows.map((row) => ({
          row_number: row.rowNumber,
          code: row.errorCode ?? "error",
          message: row.errorMessage ?? "",
        })),
        errors_truncated: found.errorCount > DETAIL_ERRORS,
      };
    },
  );

  app.get(
    "/imports/:id/rows",
    {
      schema: {
        ...common,
        summary: "Outcome of each row of an import",
        description: "In file order. Pass `next_after` back as `after` for the next page.",
        params,
        querystring: importRowsQuerySchema,
        response: {
          200: z.object({
            rows: z.array(importRowResponseSchema),
            next_after: z.number().int().nullable(),
          }),
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { rows, hasMore } = await importsService.rows(request.userId, request.params.id, {
        status: request.query.status,
        after: request.query.after,
        limit: request.query.limit,
      });

      return {
        rows: rows.map((row) => ({
          row_number: row.rowNumber,
          status: row.status,
          code: row.errorCode,
          message: row.errorMessage,
        })),
        next_after: hasMore ? (rows.at(-1)?.rowNumber ?? null) : null,
      };
    },
  );
};
