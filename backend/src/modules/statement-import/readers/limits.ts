export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const MAX_ROWS = 100_000;

// Per account: how many uploads a day, and how many files may wait to be read at once.
export const MAX_IMPORTS_PER_DAY = 50;

export const MAX_UNFINISHED_IMPORTS = 10;

export const MAX_STORED_FILE_BYTES = 30 * 1024 * 1024;

export const MAX_COLUMNS = 100;

// A sheet of 100,000 statement rows unpacks to a few tens of megabytes.
export const MAX_XLSX_PART_BYTES = 60 * 1024 * 1024;

export const MAX_XLSX_TOTAL_BYTES = 100 * 1024 * 1024;

export const MAX_CELLS = 2_000_000;

export const MAX_SHARED_STRINGS = 1_000_000;

export const MAX_XML_DEPTH = 64;

export const XLSX_PARSE_TIMEOUT_MS = 30_000;

export const XLSX_WORKER_HEAP_MB = 768;

export const MAX_XLSX_ENTRIES = 2000;
