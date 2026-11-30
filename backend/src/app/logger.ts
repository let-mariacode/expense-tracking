import { pino, type Logger } from "pino";

/**
 * Paths that must never reach the logs: bearer tokens, cookies (the refresh
 * token) and anything that looks like a credential. See CLAUDE.md, Security.
 */
export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  "*.password",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
];

/** One logger setup for the API server and the worker. */
export function createLogger(options: { name: string; level?: string }): Logger {
  return pino({
    name: options.name,
    level: options.level ?? "info",
    redact: { paths: LOG_REDACT_PATHS, censor: "[redacted]" },
  });
}
