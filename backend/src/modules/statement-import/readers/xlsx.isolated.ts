import type { Grid } from "../types.js";

import { readOnThread } from "./isolated.js";
import { XLSX_PARSE_TIMEOUT_MS, XLSX_WORKER_HEAP_MB } from "./limits.js";

export function readXlsxIsolated(
  bytes: Uint8Array,
  timeoutMs: number = XLSX_PARSE_TIMEOUT_MS,
): Promise<Grid> {
  return readOnThread({
    worker: "xlsx.worker",
    bytes,
    timeoutMs,
    heapMb: XLSX_WORKER_HEAP_MB,
    invalidCode: "invalid_xlsx",
  });
}
