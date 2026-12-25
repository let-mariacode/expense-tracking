import type { Database } from "../../infrastructure/database/client.js";
import type { IMPORT_FORMATS, ImportRow } from "../../infrastructure/database/schema/index.js";
import { createKeyedTurns, createTurns } from "../../shared/concurrency/one-at-a-time.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";

import { createImportsRepository, type ImportsRepository } from "./imports.repository.js";
import { genericMappingSchema, type GenericMapping } from "./parsers/generic.mapping.js";
import { previewPdf, type PdfPreview } from "./pdf-table/preview.js";
import {
  MAX_IMPORTS_PER_DAY,
  MAX_PREVIEWS_PER_ACCOUNT,
  MAX_QUEUED_PREVIEWS,
  MAX_STORED_FILE_BYTES,
  MAX_UNFINISHED_IMPORTS,
  MAX_UPLOAD_BYTES,
} from "./readers/limits.js";
import { readPdfIsolated } from "./readers/pdf.isolated.js";
import { detectFile } from "./readers/sniff.js";
import { StatementFileError } from "./types.js";

export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export type EnqueueImport = (importId: string) => Promise<void>;

export interface UploadedStatement {
  walletId: string;
  format: ImportFormat;
  filename: string;
  mimeType: string;
  content: Buffer;
  mapping?: string | undefined;
}

const ACCEPTED_MIME_TYPES = {
  csv: [
    "text/csv",
    "application/csv",
    "text/plain",
    "application/vnd.ms-excel",
    "application/octet-stream",
  ],
  pdf: ["application/pdf", "application/x-pdf", "application/octet-stream"],
  xlsx: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
    "application/zip",
    "application/x-zip-compressed",
  ],
} as const;

const unsupported = (code: string, message: string) => new AppError(415, code, message);

const invalidUpload = (code: string, message: string) => new AppError(400, code, message);

export const importNotFound = () => notFound("import_not_found", "Import not found");

const DAY_MS = 24 * 60 * 60 * 1000;

const quotaExceeded = (message: string) => new AppError(429, "import_quota", message);

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");

  return dot < 0 ? "" : filename.slice(dot + 1).toLowerCase();
}

export function cleanFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";

  const cleaned = Array.from(base)
    .filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
    .join("")
    .trim();

  return cleaned.slice(0, 255) || "statement";
}

export function createImportsService(deps: { db: Database; enqueue: EnqueueImport }) {
  const { db, enqueue } = deps;

  const repo: ImportsRepository = createImportsRepository(db);

  // Read one after another: the memory limit of a reading counts the whole process.
  const busy = () => new AppError(429, "server_busy", "The server is busy, try again in a moment");

  const inPreviewTurn = createTurns(MAX_QUEUED_PREVIEWS, busy);
  const inAccountTurn = createKeyedTurns(MAX_PREVIEWS_PER_ACCOUNT, busy);

  return {
    async create(
      userId: string,
      upload: UploadedStatement,
    ): Promise<Omit<ImportRow, "fileContent">> {
      if (upload.content.length === 0) throw invalidUpload("empty_file", "The file is empty");

      if (upload.content.length > MAX_UPLOAD_BYTES) {
        throw new AppError(413, "file_too_large", "The file is larger than 10 MB");
      }

      const extension = extensionOf(upload.filename);

      if (extension !== "csv" && extension !== "xlsx" && extension !== "pdf") {
        throw unsupported(
          "unsupported_file_type",
          "Only .csv, .xlsx and .pdf files can be imported",
        );
      }

      const mimeType = upload.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";

      if (mimeType && !(ACCEPTED_MIME_TYPES[extension] as readonly string[]).includes(mimeType)) {
        throw unsupported(
          "unsupported_file_type",
          `A ${mimeType} file cannot be imported as .${extension}`,
        );
      }

      const detected = detectFile(upload.content);

      if (detected !== extension) {
        throw unsupported(
          "file_content_mismatch",
          `The content of the file is not a valid .${extension} file`,
        );
      }

      let mapping: Record<string, unknown> | null = null;

      if (upload.format === "generic") {
        mapping = parseMapping(upload.mapping);
      } else if (upload.mapping !== undefined) {
        throw invalidUpload(
          "mapping_not_allowed",
          "A column mapping is only used with the generic format",
        );
      }

      const wallet = await createWalletsRepository(db).findOwned(userId, upload.walletId);

      if (!wallet) throw walletNotFound();

      if (wallet.archivedAt) throw new AppError(409, "wallet_archived", "The wallet is archived");

      if (wallet.source === "monobank") {
        throw new AppError(
          409,
          "wallet_synced",
          "This wallet is filled by Monobank synchronization",
        );
      }

      const row = await db.transaction(async (tx) => {
        const imports = createImportsRepository(tx);

        // Uploads sent at once must not all pass the quota before any of them is counted.
        await imports.lockUser(userId);

        const since = new Date(Date.now() - DAY_MS);
        const usage = await imports.usage(userId, since);

        if (usage.recent >= MAX_IMPORTS_PER_DAY) {
          throw quotaExceeded(`No more than ${MAX_IMPORTS_PER_DAY} files can be imported a day`);
        }

        if (
          usage.unfinished >= MAX_UNFINISHED_IMPORTS ||
          usage.storedBytes + upload.content.length > MAX_STORED_FILE_BYTES
        ) {
          throw quotaExceeded("Wait until the files already uploaded have been imported");
        }

        return imports.insert({
          userId,
          walletId: wallet.id,
          format: upload.format,
          fileKind: extension,
          originalFilename: cleanFilename(upload.filename),
          fileSize: upload.content.length,
          mapping,
          fileContent: upload.content,
        });
      });

      try {
        await enqueue(row.id);
      } catch {
        await repo.markFailedToQueue(row.id);

        throw new AppError(
          503,
          "queue_unavailable",
          "The import could not be queued, try again later",
        );
      }

      const { fileContent: _bytes, ...stored } = row;

      return stored;
    },

    /** Reads a PDF of an unknown layout without storing anything, for the user to check. */
    async preview(
      userId: string,
      upload: {
        walletId: string;
        content: Buffer;
        mapping?: string | undefined;
        headerLine?: number | undefined;
      },
    ): Promise<PdfPreview> {
      if (detectFile(upload.content) !== "pdf") {
        throw unsupported("file_content_mismatch", "The preview reads PDF files only");
      }

      const wallet = await createWalletsRepository(db).findOwned(userId, upload.walletId);

      if (!wallet) throw walletNotFound();

      const mapping = upload.mapping === undefined ? undefined : parseMapping(upload.mapping);

      try {
        return await previewPdf(db, {
          userId,
          walletCurrency: wallet.currency,
          lines: await inAccountTurn(userId, () =>
            inPreviewTurn(() => readPdfIsolated(upload.content)),
          ),
          mapping,
          headerLine: upload.headerLine,
        });
      } catch (err) {
        if (err instanceof StatementFileError) throw invalidUpload(err.code, err.message);

        throw err;
      }
    },

    async get(userId: string, id: string) {
      const found = await repo.find(userId, id);

      if (!found) throw importNotFound();

      return found;
    },

    list: (userId: string, limit: number) => repo.list(userId, limit),

    async possibleDuplicates(userId: string, id: string) {
      const found = await this.get(userId, id);

      if (found.status !== "completed") return { total: 0, items: [] };

      return repo.findPossibleDuplicates(userId, id);
    },

    async rows(
      userId: string,
      id: string,
      query: {
        status?: "imported" | "duplicate" | "skipped" | "error" | undefined;
        after?: number | undefined;
        limit: number;
      },
    ) {
      await this.get(userId, id);

      const rows = await repo.listRows(userId, id, {
        status: query.status,
        afterRow: query.after,
        limit: query.limit + 1,
      });

      return { rows: rows.slice(0, query.limit), hasMore: rows.length > query.limit };
    },
  };
}

function parseMapping(text: string | undefined): GenericMapping {
  if (text === undefined || text.trim() === "") {
    throw invalidUpload("mapping_required", "The generic format needs a column mapping");
  }

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    throw invalidUpload("invalid_mapping", "The column mapping is not valid JSON");
  }

  const parsed = genericMappingSchema.safeParse(value);

  if (!parsed.success) {
    throw new AppError(
      400,
      "invalid_mapping",
      "The column mapping is invalid",
      parsed.error.issues.map((issue) => ({
        path: `mapping.${issue.path.join(".")}`.replace(/\.$/, ""),
        message: issue.message,
      })),
    );
  }

  return parsed.data;
}

export type ImportsService = ReturnType<typeof createImportsService>;
