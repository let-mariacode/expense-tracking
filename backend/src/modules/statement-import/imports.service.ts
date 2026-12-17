import type { Database } from "../../infrastructure/database/client.js";
import type { IMPORT_FORMATS, ImportRow } from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";
import { genericMappingSchema } from "./parsers/generic.mapping.js";
import { createImportsRepository, type ImportsRepository } from "./imports.repository.js";
import { MAX_UPLOAD_BYTES } from "./readers/limits.js";
import { detectFile } from "./readers/sniff.js";

export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/** Called once the import is stored: hands it to the background job. */
export type EnqueueImport = (importId: string) => Promise<void>;

export interface UploadedStatement {
  walletId: string;
  format: ImportFormat;
  filename: string;
  /** The type the client claims. Only checked for plausibility. */
  mimeType: string;
  content: Buffer;
  /** The raw `mapping` field of the generic format (a JSON text). */
  mapping?: string | undefined;
}

/** Client-claimed types accepted for each extension; the content decides what a file is. */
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

/** The formats whose statement can be read from a PDF. */
const PDF_FORMATS: readonly ImportFormat[] = ["wise", "privatbank", "revolut"];

const unsupported = (code: string, message: string) => new AppError(415, code, message);

const invalidUpload = (code: string, message: string) => new AppError(400, code, message);

export const importNotFound = () => notFound("import_not_found", "Import not found");

/** The extension that counts: the last one, lowercase. */
function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");

  return dot < 0 ? "" : filename.slice(dot + 1).toLowerCase();
}

/**
 * The name shown back to the user: the last path segment, without control
 * characters, at most 255 characters. It is never used as a path.
 */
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

  return {
    /**
     * Checks the upload (extension, claimed type, the real content, size, wallet,
     * mapping), stores it and queues the background job. Nothing is parsed here.
     */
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

      if (extension === "pdf" && !PDF_FORMATS.includes(upload.format)) {
        throw unsupported(
          "pdf_not_supported",
          "A PDF can only be imported in the Wise, PrivatBank or Revolut format. Export this statement as CSV or XLSX",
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

      // A file's rows carry no bank ids, so they would repeat synced movements.
      if (wallet.source === "monobank") {
        throw new AppError(
          409,
          "wallet_synced",
          "This wallet is filled by Monobank synchronization",
        );
      }

      const row = await repo.insert({
        userId,
        walletId: wallet.id,
        format: upload.format,
        fileKind: extension,
        originalFilename: cleanFilename(upload.filename),
        fileSize: upload.content.length,
        mapping,
        fileContent: upload.content,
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

    async get(userId: string, id: string) {
      const found = await repo.find(userId, id);

      if (!found) throw importNotFound();

      return found;
    },

    list: (userId: string, limit: number) => repo.list(userId, limit),

    /** Rows of a finished import that look like rows stored from another source (a warning only). */
    async possibleDuplicates(userId: string, id: string) {
      const found = await this.get(userId, id);

      if (found.status !== "completed") return { total: 0, items: [] };

      return repo.findPossibleDuplicates(userId, id);
    },

    /** One page of row outcomes in file order; `after` is the last row number of the previous page. */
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

function parseMapping(text: string | undefined): Record<string, unknown> {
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
