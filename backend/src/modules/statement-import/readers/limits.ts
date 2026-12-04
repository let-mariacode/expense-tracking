/** Largest upload (CLAUDE.md: CSV and XLSX up to 10 MB). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Rows read from one file; more is refused rather than silently cut. */
export const MAX_ROWS = 100_000;

/** Columns read per row; cells beyond are ignored. */
export const MAX_COLUMNS = 100;

/** Uncompressed size of any one part of an XLSX file (a zip bomb guard). */
export const MAX_XLSX_PART_BYTES = 100 * 1024 * 1024;

/** Uncompressed size of all parts of an XLSX file together. */
export const MAX_XLSX_TOTAL_BYTES = 300 * 1024 * 1024;

export const MAX_XLSX_ENTRIES = 2000;
