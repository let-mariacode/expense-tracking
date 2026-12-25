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

export const PDF_PARSE_TIMEOUT_MS = 20_000;

export const PDF_WORKER_HEAP_MB = 768;

// How much the process may grow while one PDF is read, buffers outside the heap included.
export const PDF_MEMORY_GROWTH_MB = 600;

// What the compressed streams of a PDF may unpack to, together.
export const MAX_PDF_INFLATED_BYTES = 100 * 1024 * 1024;

// PDF previews one API process holds at once: one being read, the rest waiting for their turn.
// Three readings of the longest allowed time still end about when the proxy stops waiting.
export const MAX_QUEUED_PREVIEWS = 3;

// Previews of one account waiting at once. Only the first of them holds a place in the queue
// above, so one account cannot fill it.
export const MAX_PREVIEWS_PER_ACCOUNT = 3;
