import type { PdfLine } from "../types.js";

import { readOnThread } from "./isolated.js";
import { PDF_PARSE_TIMEOUT_MS, PDF_WORKER_HEAP_MB } from "./limits.js";

export function readPdfIsolated(
  bytes: Uint8Array,
  timeoutMs: number = PDF_PARSE_TIMEOUT_MS,
): Promise<PdfLine[]> {
  return readOnThread({
    worker: "pdf.worker",
    bytes,
    timeoutMs,
    heapMb: PDF_WORKER_HEAP_MB,
    invalidCode: "invalid_pdf",
  });
}
